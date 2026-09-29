import "server-only";
import { FREE_ITEMS, FREE_LIMIT_MESSAGE, OVERAGE, PLANS, SEPARATE_PRICING_ABOVE, type Plan } from "@/config/plans";
import { getRepo } from "../db";
import { analysisDailyLimit, billingEnabled } from "../env";
import { ServiceError } from "../errors";
import type { Role, Workspace } from "../types";

export function planFor(ws: Workspace): Plan {
  return PLANS[ws.plan] ?? PLANS.trial;
}

/** A company on the free start (first 25 items), not a paid or custom plan. */
export const isFreeStart = (ws: Pick<Workspace, "plan" | "subscription_status">) => ws.plan === "trial" && ws.subscription_status === "trialing";

export interface AccessState {
  writable: boolean;
  /** Why the company is read-only, in plain language. */
  message: string | null;
}

/**
 * Subscription state → can the company make changes? The free start never
 * expires (its limit is items, enforced in assertCanAnalyze), so free
 * companies stay writable; only a failed payment or a canceled subscription
 * makes a company read-only.
 */
export function accessState(ws: Workspace): AccessState {
  // With billing off, no subscription state ever blocks work (records are kept as they are).
  if (!billingEnabled()) return { writable: true, message: null };
  if (ws.subscription_status === "active" || ws.subscription_status === "trialing") return { writable: true, message: null };
  if (ws.subscription_status === "past_due")
    return { writable: false, message: "Your last payment didn't go through. Update your card in Billing to keep working — you can still view and export." };
  return { writable: false, message: "Your subscription isn't active. Choose a plan to keep working — you can still view and export." };
}

export function assertWritable(ws: Workspace) {
  const state = accessState(ws);
  if (!state.writable) throw new ServiceError(state.message ?? "Your plan doesn't allow changes right now.", 402);
}

/** Current billing period: the Stripe period when subscribed, else the calendar month. */
export function billingPeriod(ws: Workspace, now = new Date()): { start: string; end: string } {
  if (ws.current_period_start && ws.current_period_end && ws.subscription_status === "active") {
    return { start: ws.current_period_start, end: ws.current_period_end };
  }
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { start: start.toISOString(), end: end.toISOString() };
}

/**
 * Free items used: DISTINCT items the AI has successfully analyzed, ever.
 * Several photos of one item, re-analysis and repeated requests are the same
 * item; failed runs record nothing; usage records are kept when items are
 * deleted, so deleting never gives free items back. `pending` = items waiting
 * in the queue that would use a new free item.
 */
export async function freeItemUsage(orgId: string) {
  const repo = await getRepo();
  const [events, jobs] = await Promise.all([
    repo.selectRows("usage_events", { match: { org_id: orgId, kind: "item_analysis", billable: true } }),
    repo.selectRows("analysis_jobs", { match: { org_id: orgId }, in: { field: "status", values: ["queued", "running"] } }),
  ]);
  const counted = new Set(events.map((e) => e.item_id).filter(Boolean) as string[]);
  const pending = new Set(jobs.map((j) => j.item_id).filter((id) => !counted.has(id)));
  return { counted, pending, used: counted.size, limit: FREE_ITEMS, remaining: Math.max(0, FREE_ITEMS - counted.size - pending.size) };
}

export interface Usage {
  /** Free start: distinct items ever; paid plans: analyses this billing period. */
  analyzed: number;
  allowance: number;
  overage: number;
  overageCostUsd: number;
  aiCostUsd: number;
  /** Null for the free start (a one-time allowance, no period). */
  period: { start: string; end: string } | null;
  level: "ok" | "warning" | "exceeded";
  free: boolean;
}

export async function usageFor(ws: Workspace): Promise<Usage> {
  const repo = await getRepo();
  if (isFreeStart(ws)) {
    const [{ counted }, events] = await Promise.all([freeItemUsage(ws.id), repo.selectRows("usage_events", { match: { org_id: ws.id } })]);
    const analyzed = counted.size;
    return {
      analyzed,
      allowance: FREE_ITEMS,
      overage: 0,
      overageCostUsd: 0,
      aiCostUsd: Math.round(events.reduce((s, e) => s + (e.cost_usd ?? 0), 0) * 100) / 100,
      period: null,
      level: analyzed >= FREE_ITEMS ? "exceeded" : analyzed >= FREE_ITEMS * 0.8 ? "warning" : "ok",
      free: true,
    };
  }
  const period = billingPeriod(ws);
  const events = await repo.selectRows("usage_events", { match: { org_id: ws.id }, gte: { field: "created_at", value: period.start }, lt: { field: "created_at", value: period.end } });
  const analyzed = events.filter((e) => e.billable).length;
  const allowance = planFor(ws).itemsPerPeriod;
  const overage = Math.max(0, analyzed - allowance);
  return {
    analyzed,
    allowance,
    overage,
    overageCostUsd: Math.ceil(overage / OVERAGE.perItems) * OVERAGE.priceUsd,
    aiCostUsd: Math.round(events.reduce((s, e) => s + (e.cost_usd ?? 0), 0) * 100) / 100,
    period,
    level: analyzed >= allowance ? "exceeded" : analyzed >= allowance * 0.8 ? "warning" : "ok",
    free: false,
  };
}

/**
 * What happens past a paid plan's monthly allowance:
 * - "none": free start — choose a plan.
 * - "up_to_cap": Professional — an owner may allow extra items at the overage
 *   rate, up to SEPARATE_PRICING_ABOVE items a month in total.
 * - "separate": Business — above 2,000 a month is priced separately (no automatic charge).
 * - "existing": an overage setting that was already on before this rule; kept as agreed.
 * - "contract": Enterprise — custom terms.
 */
export type OveragePolicy = "none" | "up_to_cap" | "separate" | "existing" | "contract";

export function overagePolicy(ws: Pick<Workspace, "plan" | "overage_allowed">): OveragePolicy {
  if (ws.plan === "trial") return "none";
  if (ws.plan === "enterprise") return "contract";
  if (ws.plan === "professional") return "up_to_cap";
  return ws.overage_allowed ? "existing" : "separate";
}

export const SEPARATE_PRICING_MESSAGE = `Anything over ${SEPARATE_PRICING_ABOVE.toLocaleString()} items per month will be priced separately. Contact us for a custom quote — you can still price items manually.`;

/** The free-items message, worded for owners (who can choose a plan) or the rest of the team. */
export function freeLimitMessage(role?: Role) {
  return role === "owner" || role === undefined ? FREE_LIMIT_MESSAGE : "You’ve used your 25 free items. Ask your company owner to choose a plan to continue.";
}

/**
 * Check before queueing analyses. Already-queued work is never stopped
 * mid-sale; this only blocks *new* requests past what the plan allows.
 * `itemIds` (when known) lets the free start count only items that would use
 * a NEW free item — re-analyzing a counted item, or one already waiting, is free.
 */
export async function assertCanAnalyze(ws: Workspace, count: number, opts: { itemIds?: string[]; role?: Role } = {}) {
  assertWritable(ws);
  if (ws.is_demo) return; // the sample company never touches real allowances
  if (!billingEnabled()) return assertWithinDailySafeguard(ws, count);
  if (isFreeStart(ws)) {
    const free = await freeItemUsage(ws.id);
    const fresh = opts.itemIds ? opts.itemIds.filter((id) => !free.counted.has(id) && !free.pending.has(id)).length : count;
    if (free.counted.size + free.pending.size + fresh <= FREE_ITEMS) return;
    throw new ServiceError(freeLimitMessage(opts.role), 402, { code: "free_items_used", used: free.counted.size, limit: FREE_ITEMS });
  }
  const usage = await usageFor(ws);
  // Work already waiting in the queue counts too, so rapid or bulk requests can't overshoot.
  const repo = await getRepo();
  const pending = await repo.countRows("analysis_jobs", { match: { org_id: ws.id }, in: { field: "status", values: ["queued", "running"] } });
  const total = usage.analyzed + pending + count;
  if (total <= usage.allowance) return;
  const policy = overagePolicy(ws);
  if (policy === "up_to_cap" && ws.overage_allowed && total <= SEPARATE_PRICING_ABOVE) return;
  if ((policy === "existing" || policy === "contract") && ws.overage_allowed) return;
  const left = Math.max(0, usage.allowance - usage.analyzed - pending);
  const message =
    policy === "up_to_cap" && total <= SEPARATE_PRICING_ABOVE
      ? `This would go over your plan's ${usage.allowance} analyzed items this month (${left} left). An owner can allow extra items in Billing (${"$"}${OVERAGE.priceUsd} per ${OVERAGE.perItems}, up to ${SEPARATE_PRICING_ABOVE.toLocaleString()} a month in total), or you can price items manually.`
      : policy === "contract"
        ? `This would go over the ${usage.allowance.toLocaleString()} analyzed items in your agreement. Contact us to extend it — you can still price items manually.`
        : SEPARATE_PRICING_MESSAGE;
  throw new ServiceError(message, 402);
}

/**
 * Last check right before a queued analysis runs. The queue runs one
 * free-start analysis at a time per company, so this is exact even when many
 * requests arrive at once or several servers share the queue.
 */
export async function freeItemAvailableFor(ws: Workspace, itemId: string) {
  if (!billingEnabled() || ws.is_demo || !isFreeStart(ws)) return true;
  const { counted } = await freeItemUsage(ws.id);
  return counted.has(itemId) || counted.size < FREE_ITEMS;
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

export async function seatUsage(ws: Workspace) {
  const repo = await getRepo();
  const members = await repo.countRows("memberships", { match: { org_id: ws.id } });
  const invites = await repo.selectRows("invites", { match: { org_id: ws.id, accepted_at: null } });
  const pending = invites.filter((i) => i.expires_at > new Date().toISOString()).length;
  // Seat limits come from plans, so they're lifted while billing is off.
  return { members, pending, limit: billingEnabled() ? planFor(ws).seats : Number.POSITIVE_INFINITY };
}

/** Billing endpoints refuse to act while billing is off, so this release can never start checkout or a charge. */
export function assertBillingEnabled() {
  if (!billingEnabled()) throw new ServiceError("Billing isn't part of this release.", 404);
}
