import { FREE_ITEMS } from "@/config/plans";
import type { AnalysisRun, Item, ItemUsage, UsageEvent, Workspace } from "../types";

/** Providers that aren't real AI: the offline test analyzer and seeded fixtures. */
const NOT_REAL = new Set(["mock", "demo_fixture", "rules", "ai_estimate"]);

/**
 * Carry existing usage into the item allowance, without resetting it or
 * charging for it. Every item a real business has already had successfully
 * analyzed by real AI counts once, in the order it was first analyzed: the
 * first FREE_ITEMS as free items, any beyond that as "legacy" (counted, never
 * charged). Demo companies and test-analyzer runs are left out. Deleted items
 * still count (their usage records outlive them), as they always did.
 * Mirrors the backfill in supabase/migrations/20261101000000_item_usage.sql.
 */
export function backfillItemUsage(data: {
  workspaces: Workspace[];
  items: Pick<Item, "id" | "workspace_id" | "sale_id">[];
  ai_analysis_runs: Pick<AnalysisRun, "item_id" | "operation" | "status" | "provider" | "started_at" | "completed_at">[];
  usage_events: Pick<UsageEvent, "org_id" | "kind" | "billable" | "item_id" | "sale_id" | "created_at">[];
  item_usage: ItemUsage[];
}): Omit<ItemUsage, "id" | "created_at">[] {
  const real = new Set(data.workspaces.filter((w) => !w.is_demo).map((w) => w.id));
  const items = new Map(data.items.map((i) => [i.id, i]));
  const runsByItem = new Map<string, typeof data.ai_analysis_runs>();
  for (const r of data.ai_analysis_runs) if (r.operation === "item_analysis") runsByItem.set(r.item_id, [...(runsByItem.get(r.item_id) ?? []), r]);
  const realSuccess = (itemId: string) => (runsByItem.get(itemId) ?? []).filter((r) => r.status === "succeeded" && !NOT_REAL.has(r.provider));
  // An item that still exists counts only with a real successful analysis; a deleted item counts from its usage record.
  const first = new Map<string, { org: string; sale: string | null; at: string }>();
  const note = (org: string, itemId: string, sale: string | null, at: string) => {
    const key = `${org}:${itemId}`;
    const prev = first.get(key);
    if (!prev || at < prev.at) first.set(key, { org, sale, at });
  };
  for (const e of data.usage_events) {
    if (e.kind !== "item_analysis" || !e.billable || !e.item_id || !real.has(e.org_id)) continue;
    if (items.has(e.item_id) && !realSuccess(e.item_id).length) continue;
    note(e.org_id, e.item_id, e.sale_id, e.created_at);
  }
  for (const itemId of runsByItem.keys()) {
    const item = items.get(itemId);
    if (!item || !real.has(item.workspace_id)) continue;
    for (const r of realSuccess(itemId)) note(item.workspace_id, itemId, item.sale_id, r.completed_at ?? r.started_at);
  }
  const existing = new Set(data.item_usage.map((u) => `${u.org_id}:${u.item_id}`));
  const freeUsed = new Map<string, number>();
  for (const u of data.item_usage) if (u.charge === "free") freeUsed.set(u.org_id, (freeUsed.get(u.org_id) ?? 0) + 1);
  const rows: Omit<ItemUsage, "id" | "created_at">[] = [];
  for (const [key, v] of [...first.entries()].sort((a, b) => (a[1].at < b[1].at ? -1 : a[1].at > b[1].at ? 1 : 0))) {
    if (existing.has(key)) continue;
    const used = freeUsed.get(v.org) ?? 0;
    const charge = used < FREE_ITEMS ? "free" : "legacy";
    if (charge === "free") freeUsed.set(v.org, used + 1);
    rows.push({ org_id: v.org, item_id: key.slice(v.org.length + 1), sale_id: v.sale, status: "counted", charge, reserved_at: v.at, counted_at: v.at, stripe_reported_at: null });
  }
  return rows;
}
