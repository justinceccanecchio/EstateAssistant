import "server-only";
import { approvalChecks, blockingChecks } from "../approval";
import { getCompany, type RequestContext } from "../auth/context";
import { assertCanAnalyze, billingChoiceRequired, isNewReservation, releaseReservations, reserveAllowance, usageSummary } from "../billing/entitlements";
import { withOrgLock } from "../org-lock";
import { aiConfigured } from "../ai";
import { getRepo } from "../db";
import { AI_NOT_CONFIGURED_MESSAGE } from "../env";
import type { ItemPatch } from "../db/repository";
import { ServiceError } from "../errors";
import { formatMoney } from "../format";
import { applyFilters, type InventoryFilters } from "../inventory-filters";
import { isPricingStale } from "../pricing/fingerprint";
import { tagFriendly } from "../pricing/round";
import { canTransition } from "../status";
import type { Comparable, Item } from "../types";
import { AI_EDITABLE_FIELDS } from "../ai/normalize";
import { loadSale, queueAnalysis } from "./items";

export type BulkAction =
  | { action: "set_category"; value: string }
  | { action: "set_room"; value: string }
  | { action: "assign"; value: string | null }
  | { action: "pricing_rule"; rule: { kind: "accept_suggested" | "adjust_pct" | "round"; pct?: number } }
  | { action: "approve" }
  | { action: "analyze" };

export interface BulkResult {
  affected: number;
  skipped: { item_number: number; reason: string }[];
  message: string;
  queuedJobs?: number;
}

const MAX_BULK = 5000;

/** Resolve the target: explicit ids, or everything matching the inventory filter. */
async function resolveItems(ctx: RequestContext, saleId: string, target: { ids?: string[]; filter?: InventoryFilters }) {
  const sale = await loadSale(ctx, saleId);
  const repo = await getRepo();
  const [items, photos, comps] = await Promise.all([repo.listItems(sale.id), repo.listSalePhotos(sale.id), repo.listSaleComparables(sale.id)]);
  const photoCount = new Map<string, number>();
  for (const p of photos) photoCount.set(p.item_id, (photoCount.get(p.item_id) ?? 0) + 1);
  const compsBy = new Map<string, Comparable[]>();
  for (const c of comps) compsBy.set(c.item_id, [...(compsBy.get(c.item_id) ?? []), c]);
  const stale = (i: Item) => isPricingStale(i, compsBy.get(i.id) ?? []);
  let chosen: Item[];
  if (target.ids) {
    const ids = new Set(target.ids);
    chosen = items.filter((i) => ids.has(i.id));
  } else if (target.filter) {
    const rows = items.map((i) => ({
      ...i,
      assigned_to: i.assigned_to ?? (i.location ? (sale.room_assignments[i.location] ?? null) : null),
      pricingStale: stale(i),
      photoCount: photoCount.get(i.id) ?? 0,
    }));
    const ids = new Set(applyFilters(rows, target.filter, ctx.userId).map((r) => r.id));
    chosen = items.filter((i) => ids.has(i.id));
  } else throw new ServiceError("Choose some items first.");
  if (chosen.length > MAX_BULK) throw new ServiceError(`Bulk actions are limited to ${MAX_BULK.toLocaleString()} items at a time. Narrow the filter.`);
  return { sale, items: chosen, stale, photoCount };
}

export async function runBulkAction(ctx: RequestContext, saleId: string, target: { ids?: string[]; filter?: InventoryFilters }, input: BulkAction): Promise<BulkResult> {
  const repo = await getRepo();
  const { sale, items, stale, photoCount } = await resolveItems(ctx, saleId, target);
  const skipped: BulkResult["skipped"] = [];
  const editable = items.filter((i) => {
    if (i.status === "approved" && input.action !== "assign") {
      skipped.push({ item_number: i.item_number, reason: "Approved — reopen it to change" });
      return false;
    }
    return true;
  });
  const logSummary = (message: string, metadata: Record<string, unknown> = {}) =>
    repo.logActivity({ workspace_id: sale.workspace_id, sale_id: sale.id, item_id: null, type: "bulk_action", message, metadata: { ...metadata, by: ctx.userId, action: input.action } });

  switch (input.action) {
    case "set_category":
    case "set_room": {
      const field = input.action === "set_category" ? "category" : "location";
      const value = input.value.trim().slice(0, 100);
      const patches = editable.map((i) => ({ id: i.id, patch: { [field]: value, field_sources: { ...i.field_sources, [field]: "operator" } } as ItemPatch }));
      await repo.updateItemsEach(patches);
      await repo.insertRevisions(editable.map((i) => ({ item_id: i.id, field, old_value: i[field], new_value: value, source: "operator" as const })));
      const message = `${field === "category" ? "Category" : "Room"} set to “${value}” on ${patches.length} item${patches.length === 1 ? "" : "s"}`;
      await logSummary(message);
      return { affected: patches.length, skipped, message };
    }
    case "assign": {
      if (input.value) {
        const [member] = await repo.selectRows("memberships", { match: { org_id: ctx.workspaceId, user_id: input.value }, limit: 1 });
        if (!member) throw new ServiceError("That person isn't on your team.");
      }
      await repo.updateItems(items.map((i) => i.id), { assigned_to: input.value });
      const message = input.value ? `Assigned ${items.length} item${items.length === 1 ? "" : "s"}` : `Unassigned ${items.length} item${items.length === 1 ? "" : "s"}`;
      await logSummary(message, { assigned_to: input.value });
      return { affected: items.length, skipped: [], message };
    }
    case "pricing_rule": {
      const { kind, pct = 0 } = input.rule;
      if (kind === "adjust_pct" && (!Number.isFinite(pct) || pct < -90 || pct > 500)) throw new ServiceError("Use a percentage between -90 and 500.");
      const patches: { id: string; patch: ItemPatch }[] = [];
      for (const i of editable) {
        const suggestion = i.suggested_tag_price != null && !stale(i) ? i.suggested_tag_price : null;
        const base = kind === "accept_suggested" ? suggestion : (i.draft_price ?? suggestion);
        if (base == null) {
          skipped.push({ item_number: i.item_number, reason: stale(i) ? "Suggestion is out of date" : "No price or current suggestion" });
          continue;
        }
        const next = kind === "adjust_pct" ? tagFriendly(base * (1 + pct / 100)) : kind === "round" ? tagFriendly(base) : base;
        patches.push({ id: i.id, patch: { draft_price: next } });
      }
      await repo.updateItemsEach(patches);
      const label = kind === "accept_suggested" ? "Used current suggestions as draft prices" : kind === "round" ? "Rounded draft prices" : `Adjusted prices by ${pct > 0 ? "+" : ""}${pct}%`;
      const message = `${label} on ${patches.length} item${patches.length === 1 ? "" : "s"}`;
      await logSummary(message, { rule: input.rule });
      return { affected: patches.length, skipped, message };
    }
    case "approve": {
      // Same policy as single-item approval; anything that needs a person's judgment is skipped, never auto-acknowledged.
      const now = new Date().toISOString();
      const patches: { id: string; patch: ItemPatch }[] = [];
      let total = 0;
      for (const i of editable) {
        const isStale = stale(i);
        const suggestion = i.suggested_tag_price != null && !isStale ? i.suggested_tag_price : null;
        const price = i.draft_price ?? suggestion;
        const checks = approvalChecks(i, { price, pricingStale: isStale });
        const blocking = blockingChecks(checks);
        const acks = checks.filter((c) => c.kind === "ack");
        if (blocking.length || acks.length || !canTransition(i.status, "approved")) {
          skipped.push({ item_number: i.item_number, reason: [...blocking, ...acks].map((c) => c.label).join("; ") || `Can't approve while ${i.status.replace("_", " ")}` });
          continue;
        }
        const sources = { ...i.field_sources };
        for (const f of AI_EDITABLE_FIELDS) if (sources[f] === "ai") sources[f] = "ai_accepted";
        const basis = suggestion != null && price === suggestion ? "suggestion" : "operator";
        patches.push({
          id: i.id,
          patch: {
            status: "approved",
            title: i.title?.trim() ? i.title : i.quick_label,
            approved_price: price!,
            draft_price: null,
            approved_at: now,
            ai_price_at_approval: i.suggested_tag_price,
            price_changed_by_operator: i.suggested_tag_price != null ? price !== i.suggested_tag_price : null,
            field_sources: sources,
            approval_record: {
              approved_at: now,
              price: price!,
              price_basis: basis,
              suggestion_outdated: isStale,
              acknowledged: [],
              pricing_run_id: i.latest_pricing_run_id,
              snapshot: { title: i.title ?? i.quick_label, description: i.description, condition: i.condition, functional_status: i.functional_status, quantity: i.quantity, used_comparable_ids: [] },
            },
          },
        });
        total += price!;
      }
      await repo.updateItemsEach(patches);
      await repo.insertRevisions(patches.map((p) => ({ item_id: p.id, field: "status", old_value: null, new_value: "approved", source: "operator" as const })));
      const message = `Approved ${patches.length} item${patches.length === 1 ? "" : "s"} (${formatMoney(total)})${skipped.length ? ` · ${skipped.length} need a closer look` : ""}`;
      await logSummary(message, { item_ids: patches.map((p) => p.id) });
      return { affected: patches.length, skipped, message };
    }
    case "analyze": {
      if (!aiConfigured()) throw new ServiceError(AI_NOT_CONFIGURED_MESSAGE, 503, { code: "ai_not_configured" });
      const eligible = editable.filter((i) => {
        if (!photoCount.get(i.id)) {
          skipped.push({ item_number: i.item_number, reason: "No photos" });
          return false;
        }
        if (i.status === "analyzing") {
          skipped.push({ item_number: i.item_number, reason: "Already analyzing" });
          return false;
        }
        return true;
      });
      let queued = 0;
      // Reserve allowance for the whole selection in one atomic step (exact across requests and servers):
      // items already counted or waiting use none; new ones fill the free items left, in order.
      await withOrgLock(ctx.workspaceId, async () => {
        const company = await getCompany(ctx.workspaceId);
        await assertCanAnalyze(company, eligible.length);
        const allowance = await reserveAllowance(company, eligible);
        const blockedReason = billingChoiceRequired(company, ctx.role, 0).message;
        const toQueue = eligible.filter((i) => {
          if (allowance[i.id] !== "blocked") return true;
          skipped.push({ item_number: i.item_number, reason: blockedReason });
          return false;
        });
        if (!toQueue.length && eligible.length) throw billingChoiceRequired(company, ctx.role, (await usageSummary(company)).freeUsed);
        for (const i of toQueue) {
          try {
            const r = await queueAnalysis(ctx, i.id, { preReserved: allowance[i.id] });
            if (!r.alreadyRunning) queued += 1;
          } catch (err) {
            // queueAnalysis gives back reservations it made; this covers any it never reached.
            if (isNewReservation(allowance[i.id])) await releaseReservations(company.id, [i.id]).catch(() => undefined);
            skipped.push({ item_number: i.item_number, reason: err instanceof Error ? err.message : "Couldn't queue" });
          }
        }
      });
      const message = `Queued ${queued} item${queued === 1 ? "" : "s"} for analysis`;
      await logSummary(message);
      return { affected: queued, skipped, message, queuedJobs: queued };
    }
  }
}
