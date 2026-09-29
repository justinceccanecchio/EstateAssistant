import "server-only";
import { OVERAGE, PLANS, type Plan } from "@/config/plans";
import { getRepo } from "../db";
import { ServiceError } from "../errors";
import type { Workspace } from "../types";

export function planFor(ws: Workspace): Plan {
  return PLANS[ws.plan] ?? PLANS.trial;
}

export interface AccessState {
  writable: boolean;
  /** Why the company is read-only (or a warning), in plain language. */
  message: string | null;
  trialDaysLeft: number | null;
}

/** Trial and subscription state → can the company make changes? */
export function accessState(ws: Workspace, now = Date.now()): AccessState {
  if (ws.subscription_status === "active") return { writable: true, message: null, trialDaysLeft: null };
  if (ws.subscription_status === "trialing") {
    const end = ws.trial_ends_at ? new Date(ws.trial_ends_at).getTime() : 0;
    const days = Math.ceil((end - now) / 86_400_000);
    if (end > now) return { writable: true, message: days <= 3 ? `Your trial ends in ${days} day${days === 1 ? "" : "s"}.` : null, trialDaysLeft: days };
    return { writable: false, message: "Your free trial has ended. Choose a plan to keep working — you can still view and export everything.", trialDaysLeft: 0 };
  }
  if (ws.subscription_status === "past_due")
    return { writable: false, message: "Your last payment didn't go through. Update your card in Billing to keep working — you can still view and export.", trialDaysLeft: null };
  return { writable: false, message: "Your subscription isn't active. Choose a plan to keep working — you can still view and export.", trialDaysLeft: null };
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

export interface Usage {
  analyzed: number;
  allowance: number;
  overage: number;
  overageCostUsd: number;
  aiCostUsd: number;
  period: { start: string; end: string };
  level: "ok" | "warning" | "exceeded";
}

export async function usageFor(ws: Workspace): Promise<Usage> {
  const repo = await getRepo();
  const period = billingPeriod(ws);
  const events = await repo.selectRows("usage_events", { match: { org_id: ws.id }, gte: { field: "created_at", value: period.start }, lt: { field: "created_at", value: period.end } });
  const analyzed = events.filter((e) => e.billable).length;
  // E2E_TRIAL_ALLOWANCE lets end-to-end tests hit the trial limit quickly; never set it in production.
  const testTrial = ws.plan === "trial" ? Number(process.env.E2E_TRIAL_ALLOWANCE) : NaN;
  const allowance = Number.isFinite(testTrial) && testTrial > 0 ? testTrial : planFor(ws).itemsPerPeriod;
  const overage = Math.max(0, analyzed - allowance);
  return {
    analyzed,
    allowance,
    overage,
    overageCostUsd: Math.ceil(overage / OVERAGE.perItems) * OVERAGE.priceUsd,
    aiCostUsd: Math.round(events.reduce((s, e) => s + (e.cost_usd ?? 0), 0) * 100) / 100,
    period,
    level: analyzed >= allowance ? "exceeded" : analyzed >= allowance * 0.8 ? "warning" : "ok",
  };
}

/**
 * Check before queueing new analyses. Already-queued work is never stopped
 * mid-sale; this only blocks *new* requests once the allowance is used and
 * the owner hasn't allowed overage.
 */
export async function assertCanAnalyze(ws: Workspace, count: number) {
  assertWritable(ws);
  if (ws.is_demo) return;
  const usage = await usageFor(ws);
  // Work already waiting in the queue counts too, so rapid or bulk requests can't overshoot.
  const repo = await getRepo();
  const pending = await repo.countRows("analysis_jobs", { match: { org_id: ws.id }, in: { field: "status", values: ["queued", "running"] } });
  if (usage.analyzed + pending + count <= usage.allowance) return;
  const paid = ws.plan !== "trial";
  if (paid && ws.overage_allowed) return;
  const left = Math.max(0, usage.allowance - usage.analyzed - pending);
  throw new ServiceError(
    paid
      ? `This would go over your plan's ${usage.allowance} analyzed items this month (${left} left). An owner can allow overage in Billing (${"$"}${OVERAGE.priceUsd} per ${OVERAGE.perItems} items) or upgrade. You can still price items manually.`
      : `Your trial includes ${usage.allowance} analyzed items (${left} left). Choose a plan to analyze more — you can still price items manually.`,
    402,
  );
}

export async function seatUsage(ws: Workspace) {
  const repo = await getRepo();
  const members = await repo.countRows("memberships", { match: { org_id: ws.id } });
  const invites = await repo.selectRows("invites", { match: { org_id: ws.id, accepted_at: null } });
  const pending = invites.filter((i) => i.expires_at > new Date().toISOString()).length;
  return { members, pending, limit: planFor(ws).seats };
}
