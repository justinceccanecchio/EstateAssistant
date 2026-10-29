import "server-only";
import { FREE_ITEMS, freeItemsUsedMessage, PLAN_NAMES } from "@/config/plans";
import { getRepo } from "../db";
import type { ItemUsageOutcome } from "../db/repository";
import { analysisDailyLimit, billingEnabled, env } from "../env";
import { ServiceError } from "../errors";
import type { Item, ItemUsage, Role, Workspace } from "../types";

export const planName = (ws: Pick<Workspace, "plan">) => PLAN_NAMES[ws.plan] ?? PLAN_NAMES.trial;

/** A company on the free start: no paid choice yet. */
export const isFreeStart = (ws: Pick<Workspace, "plan" | "subscription_status">) => ws.plan === "trial";

export interface AccessState {
  writable: boolean;
  /** A billing problem to show, in plain language. */
  message: string | null;
}

/** A paid plan whose payment failed (Stripe keeps retrying). */
export const paymentFailed = (ws: Pick<Workspace, "plan" | "subscription_status">) =>
  billingEnabled() && ws.subscription_status === "past_due" && (ws.plan === "per_item" || ws.plan === "unlimited");

export const PAYMENT_FAILED_MESSAGE =
  "Your last payment didn't go through. Update your card in Plan & usage to analyze new items. Your existing items, photos, prices and reports stay available.";

/**
 * Billing never makes a company read-only: existing work always stays
 * available. A failed payment only pauses analysis of NEW items past the free
 * ones (see paidCoverage), with a message saying how to fix it.
 */
export function accessState(ws: Workspace): AccessState {
  return { writable: true, message: paymentFailed(ws) ? PAYMENT_FAILED_MESSAGE : null };
}

export function assertWritable(ws: Workspace) {
  const state = accessState(ws);
  if (!state.writable) throw new ServiceError(state.message ?? "Your plan doesn't allow changes right now.", 402);
}

/**
 * How a company's new items are covered once its free items are used.
 * null = nothing yet: it must choose pay-per-item or unlimited. Only an
 * active subscription counts (none can be started until Stripe is connected).
 * Earlier paid plans keep working ("legacy"), never charged per item here.
 */
export type PaidCoverage = "per_item" | "unlimited" | "legacy" | null;

export function paidCoverage(ws: Pick<Workspace, "plan" | "subscription_status">): PaidCoverage {
  if (ws.subscription_status !== "active") return null;
  // A pay-per-item or unlimited subscription only counts while billing is switched on for this
  // server, so a sandbox or stray subscription can never unlock analyses where payments are off.
  if (ws.plan === "per_item" || ws.plan === "unlimited") return billingEnabled() ? ws.plan : null;
  if (ws.plan === "professional" || ws.plan === "business" || ws.plan === "enterprise") return "legacy";
  return null;
}

export interface UsageSummary {
  /** The sample company: never metered. */
  exempt: boolean;
  limit: number;
  /** Free items used: counted plus reserved by analyses in progress. */
  freeUsed: number;
  /** Of those, still being analyzed (released again if the analysis fails). */
  freeInProgress: number;
  freeRemaining: number;
  /** Items counted beyond the free items, by how they're covered. */
  perItemCounted: number;
  unlimitedCounted: number;
  legacyCounted: number;
  coverage: PaidCoverage;
  /** Free items used up and no paid choice: new items can't be analyzed. */
  needsChoice: boolean;
}

export async function usageSummary(ws: Workspace): Promise<UsageSummary> {
  const rows = ws.is_demo ? [] : await (await getRepo()).selectRows("item_usage", { match: { org_id: ws.id } });
  const free = rows.filter((r) => r.charge === "free");
  const freeUsed = free.length;
  const coverage = paidCoverage(ws);
  const by = (c: ItemUsage["charge"]) => rows.filter((r) => r.charge === c && r.status === "counted").length;
  return {
    exempt: ws.is_demo,
    limit: FREE_ITEMS,
    freeUsed,
    freeInProgress: free.filter((r) => r.status === "reserved").length,
    freeRemaining: Math.max(0, FREE_ITEMS - freeUsed),
    perItemCounted: by("per_item"),
    unlimitedCounted: by("unlimited"),
    legacyCounted: by("legacy"),
    coverage,
    needsChoice: !ws.is_demo && freeUsed >= FREE_ITEMS && !coverage,
  };
}

/** A reservation with no queued or running job after this long is released (work that ended without finishing). */
export function reservationStaleMs() {
  return Math.max(30 * 60_000, 2 * env.analysisStaleMs);
}

export type AllowanceOutcome = ItemUsageOutcome | "exempt";

/**
 * Reserve allowance for items about to be analyzed, before any work starts.
 * Atomic per company in the database, so simultaneous and bulk requests can't
 * exceed the free items or count an item twice. Items already reserved or
 * counted come back "existing" (re-analysis uses no new allowance).
 */
export async function reserveAllowance(ws: Workspace, items: Pick<Item, "id" | "sale_id">[]): Promise<Record<string, AllowanceOutcome>> {
  if (ws.is_demo) return Object.fromEntries(items.map((i) => [i.id, "exempt" as const]));
  const repo = await getRepo();
  return repo.reserveItemUsage(
    ws.id,
    items.map((i) => ({ itemId: i.id, saleId: i.sale_id })),
    { freeLimit: FREE_ITEMS, paidCharge: paidCoverage(ws), staleBefore: new Date(Date.now() - reservationStaleMs()).toISOString() },
  );
}

/** A newly reserved item (as opposed to one already reserved or counted). */
export const isNewReservation = (o: AllowanceOutcome | undefined) => o === "free" || o === "paid";

export function billingChoiceRequired(ws: Workspace, role: Role | undefined, used: number) {
  if (paymentFailed(ws)) return new ServiceError(PAYMENT_FAILED_MESSAGE, 402, { code: "payment_failed", used, limit: FREE_ITEMS });
  return new ServiceError(freeItemsUsedMessage(role === "owner" || role === undefined), 402, { code: "billing_choice_required", used, limit: FREE_ITEMS });
}

/**
 * The item's first successful analysis: its reservation becomes counted.
 * Re-analyses find it already counted and change nothing. If an analysis
 * that began before this allowance existed has no reservation, it is
 * counted now (free while free items remain).
 */
export async function markItemCounted(ws: Workspace, item: Pick<Item, "id" | "sale_id">) {
  if (ws.is_demo) return;
  const repo = await getRepo();
  const [row] = await repo.selectRows("item_usage", { match: { org_id: ws.id, item_id: item.id }, limit: 1 });
  const at = new Date().toISOString();
  let counted: ItemUsage | null = null;
  if (row) {
    if (row.status !== "reserved") return; // already counted: a re-analysis
    // A paid item is charged under the plan in effect when its analysis succeeds (e.g. after a
    // switch to Unlimited, an item reserved under pay per item isn't billed per item). Free stays free.
    const charge = row.charge === "free" ? "free" : (paidCoverage(ws) ?? "legacy");
    counted = await repo.updateRow("item_usage", row.id, { status: "counted", counted_at: at, charge });
  } else {
    const freeUsed = await repo.countRows("item_usage", { match: { org_id: ws.id, charge: "free" } });
    const charge = freeUsed < FREE_ITEMS ? "free" : (paidCoverage(ws) ?? "legacy");
    counted = await repo
      .insertRow("item_usage", { org_id: ws.id, item_id: item.id, sale_id: item.sale_id, status: "counted", charge, reserved_at: at, counted_at: at, stripe_reported_at: null })
      .catch((err) => {
        console.error("couldn't record item usage", item.id, err);
        return null;
      });
  }
  // A pay-per-item item is reported to Stripe's meter once (retried by the queue tick if this fails).
  if (counted?.charge === "per_item") await (await import("./stripe")).reportItemUsage(ws, counted);
}

/** Give back reservations for items whose analysis didn't succeed. Counted items are never released. */
export async function releaseReservations(orgId: string, itemIds: string[]) {
  if (!itemIds.length) return;
  const repo = await getRepo();
  const ids = new Set(itemIds);
  // Only a company's in-progress reservations are read (few), so whole projects release cheaply.
  const reserved = await repo.selectRows("item_usage", { match: { org_id: orgId, status: "reserved" } });
  for (const r of reserved) if (ids.has(r.item_id)) await repo.deleteRows("item_usage", { id: r.id, status: "reserved" });
}

/**
 * Check before queueing analyses: the company can make changes, and (while
 * billing is off) the ordinary daily safeguard. The free items are enforced
 * separately by reserveAllowance(), which is exact under concurrency.
 */
export async function assertCanAnalyze(ws: Workspace, count: number) {
  assertWritable(ws);
  if (ws.is_demo) return;
  if (!billingEnabled()) await assertWithinDailySafeguard(ws, count);
}

/**
 * While billing is off: an ordinary safeguard against runaway or abusive use
 * (not a plan limit). Counts analyses started in the last 24 hours.
 */
async function assertWithinDailySafeguard(ws: Workspace, count: number) {
  const repo = await getRepo();
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const [recent, pending] = await Promise.all([
    repo.countRows("usage_events", { match: { org_id: ws.id, kind: "item_analysis" }, gte: { field: "created_at", value: since } }),
    repo.countRows("analysis_jobs", { match: { org_id: ws.id }, in: { field: "status", values: ["queued", "running"] } }),
  ]);
  const limit = analysisDailyLimit();
  if (recent + pending + count <= limit) return;
  throw new ServiceError(
    `To keep the service reliable, each business can analyze up to ${limit.toLocaleString()} items in 24 hours, and this would go over. Your photos are saved — try the rest again later, or contact us if you need more.`,
    429,
    { code: "daily_safeguard" },
  );
}

/** Team size isn't limited by any plan. */
export async function seatUsage(ws: Workspace) {
  const repo = await getRepo();
  const members = await repo.countRows("memberships", { match: { org_id: ws.id } });
  const invites = await repo.selectRows("invites", { match: { org_id: ws.id, accepted_at: null } });
  const pending = invites.filter((i) => i.expires_at > new Date().toISOString()).length;
  return { members, pending, limit: Number.POSITIVE_INFINITY };
}

/** Billing endpoints refuse to act while billing is off, so this release can never start checkout or a charge. */
export function assertBillingEnabled() {
  if (!billingEnabled()) throw new ServiceError("Billing isn't part of this release.", 404);
}
