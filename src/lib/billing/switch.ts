import "server-only";
import type Stripe from "stripe";
import { PER_ITEM_PRICE_USD, type PricingChoiceId } from "@/config/plans";
import { getRepo } from "../db";
import { billingEnabled } from "../env";
import { ServiceError } from "../errors";
import { withBillingLock } from "./lock";
import type { Workspace } from "../types";
import { paidCoverage } from "./entitlements";
import { priceEnv, reportPendingUsage, stripe, syncSubscriptionById } from "./stripe";

/**
 * In-app plan switching (Stripe's customer portal can't switch to a metered
 * price). Rules:
 *
 * - Pay per item → Unlimited: immediately. $99 is charged now to the card on
 *   file (nothing changes if it's declined) and Unlimited renews monthly from
 *   today. Per-item billing stops at the switch: items analyzed before it stay
 *   on the pay-per-item plan, which stops renewing and sends its usual final
 *   invoice at the end of its current period, so no usage is lost or billed
 *   twice (Stripe aggregates meter usage asynchronously, so it isn't cut off
 *   early).
 * - Unlimited → Pay per item: at the end of the paid Unlimited period, via a
 *   subscription schedule on the same subscription. No charge now; can be
 *   undone until then.
 * - Owners only (enforced by the routes), only while the current plan is
 *   active. Each item is charged under the plan in effect when its analysis
 *   succeeds (see markItemCounted).
 */

export type SwitchPreview = {
  from: PricingChoiceId;
  to: PricingChoiceId;
  effective: "now" | "period_end";
  /** Unix seconds. */
  effectiveAt: number;
  chargeNowCents: number;
  lines: string[];
};

export type PendingSwitch = { to: PricingChoiceId; at: number; scheduleId: string } | null;

const fmtDate = (unix: number) => new Date(unix * 1000).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

function assertCanSwitch(company: Workspace) {
  if (!billingEnabled()) throw new ServiceError("Billing isn't part of this release.", 404);
  const current = paidCoverage(company);
  if (company.subscription_status === "past_due") throw new ServiceError("Your last payment didn't go through. Update your card with Manage payment before changing plans.", 409);
  if (current !== "per_item" && current !== "unlimited") throw new ServiceError("Choose a plan first.", 409);
  if (!company.stripe_subscription_id) throw new ServiceError("No subscription found for this business.", 409);
  return current;
}

const periodOf = (sub: Stripe.Subscription) => {
  const item = sub.items.data[0];
  return { start: item?.current_period_start ?? 0, end: item?.current_period_end ?? 0 };
};

const priceIdOf = (p: string | Stripe.Price | Stripe.DeletedPrice | null | undefined) => (p ? (typeof p === "string" ? p : p.id) : null);
const pmIdOf = (p: string | Stripe.PaymentMethod | null | undefined) => (p ? (typeof p === "string" ? p : p.id) : null);

/** When a subscription is set to end (cancel at period end, or a cancel date the portal sets), else null. */
export const endsAt = (sub: Stripe.Subscription): number | null =>
  sub.cancel_at ?? (sub.cancel_at_period_end ? (periodOf(sub).end || null) : null);

/** The current plan's subscription state that the Plan & usage page shows. */
export async function planStatus(company: Workspace): Promise<{ pending: PendingSwitch; endsAt: number | null }> {
  const plan = paidCoverage(company);
  if (!billingEnabled() || (plan !== "per_item" && plan !== "unlimited") || !company.stripe_subscription_id) return { pending: null, endsAt: null };
  const sub = await stripe().subscriptions.retrieve(company.stripe_subscription_id, { expand: ["schedule"] });
  return { pending: scheduledSwitch(sub), endsAt: endsAt(sub) };
}

function scheduledSwitch(sub: Stripe.Subscription): PendingSwitch {
  const schedule = sub.schedule && typeof sub.schedule !== "string" ? sub.schedule : null;
  if (!schedule || schedule.status !== "active") return null;
  const perItem = priceEnv("STRIPE_PRICE_PER_ITEM");
  const next = schedule.phases.find((p) => p.items.some((i) => priceIdOf(i.price) === perItem));
  return next ? { to: "per_item", at: next.start_date, scheduleId: schedule.id } : null;
}

/** A switch to pay-per-item already scheduled on this company's Unlimited subscription. */
export async function pendingSwitch(company: Workspace): Promise<PendingSwitch> {
  if (!billingEnabled() || paidCoverage(company) !== "unlimited" || !company.stripe_subscription_id) return null;
  return scheduledSwitch(await stripe().subscriptions.retrieve(company.stripe_subscription_id, { expand: ["schedule"] }));
}

/** What switching would do, shown to the owner before they confirm. */
export async function previewSwitch(company: Workspace, to: PricingChoiceId): Promise<SwitchPreview> {
  const from = assertCanSwitch(company);
  if (from === to) throw new ServiceError("You're already on this plan.", 409);
  const s = stripe();
  const sub = await s.subscriptions.retrieve(company.stripe_subscription_id!);
  const period = periodOf(sub);
  const ending = endsAt(sub);
  if (to === "per_item" && ending) {
    throw new ServiceError(`This plan is set to end on ${fmtDate(ending)}. Undo the cancellation with Manage payment before switching.`, 409, { code: "plan_ending" });
  }

  if (to === "unlimited") {
    const price = await s.prices.retrieve(priceEnv("STRIPE_PRICE_UNLIMITED"));
    const charge = price.unit_amount ?? 0;
    // Pay-per-item items counted in the current period, billed on that plan's final invoice.
    const repo = await getRepo();
    const since = new Date(period.start * 1000).toISOString();
    const items = (await repo.selectRows("item_usage", { match: { org_id: company.id, charge: "per_item", status: "counted" } })).filter((r) => (r.counted_at ?? "") >= since).length;
    const now = Math.floor(Date.now() / 1000);
    return {
      from,
      to,
      effective: "now",
      effectiveAt: now,
      chargeNowCents: charge,
      lines: [
        `Today: ${money(charge)} for Unlimited, charged to your card on file. It renews monthly from today.`,
        `Unlimited starts as soon as the payment goes through. If it's declined, nothing changes.`,
        `Items analyzed before now stay on pay per item: ${items} item${items === 1 ? "" : "s"} so far this period (${money(Math.round(items * PER_ITEM_PRICE_USD * 100))}), billed on ${fmtDate(period.end)} as usual. Nothing after now is billed per item.`,
      ],
    };
  }
  const pending = await pendingSwitch(company);
  const at = pending?.at ?? period.end;
  return {
    from,
    to,
    effective: "period_end",
    effectiveAt: at,
    chargeNowCents: 0,
    lines: [
      `No charge today.`,
      `Unlimited stays active until ${fmtDate(at)}, the end of the month you've already paid for.`,
      `From ${fmtDate(at)}, each new item is ${money(PER_ITEM_PRICE_USD * 100)}, billed monthly. You can keep Unlimited instead any time before then.`,
    ],
  };
}

/**
 * Switch plans after the owner confirmed the preview. expectedChargeCents
 * must match what the preview showed, so the customer is never charged an
 * amount they didn't see.
 */
export function confirmSwitch(company: Workspace, to: PricingChoiceId, expectedChargeCents: number) {
  // One billing change at a time per company across all servers (database lease); Stripe
  // idempotency keys and reuse of an already-created subscription cover retries and restarts.
  return withBillingLock(company.id, async () => {
    const repo = await getRepo();
    const fresh = (await repo.getWorkspace(company.id))!;
    const preview = await previewSwitch(fresh, to);
    if (preview.chargeNowCents !== expectedChargeCents) {
      throw new ServiceError("The price changed since you reviewed it. Review the change again.", 409, { code: "preview_changed" });
    }
    return to === "unlimited" ? upgradeToUnlimited(fresh) : scheduleSwitchToPerItem(fresh);
  });
}

async function upgradeToUnlimited(company: Workspace) {
  const s = stripe();
  const old = await s.subscriptions.retrieve(company.stripe_subscription_id!);
  const customer = typeof old.customer === "string" ? old.customer : old.customer.id;
  const price = priceEnv("STRIPE_PRICE_UNLIMITED");

  // A previous attempt that succeeded at Stripe but didn't finish here: reuse it, never buy twice.
  const existing = (await s.subscriptions.list({ customer, status: "active", limit: 20 })).data.find(
    (x) => x.id !== old.id && x.metadata?.switched_from === old.id && x.items.data.some((i) => i.price.id === price),
  );
  let next = existing ?? null;
  if (!next) {
    const cust = await s.customers.retrieve(customer);
    const pm = pmIdOf(old.default_payment_method) ?? (!("deleted" in cust) ? pmIdOf(cust.invoice_settings?.default_payment_method) : null);
    if (!pm) throw new ServiceError("There's no card on file. Add one with Manage payment, then switch again.", 409);
    try {
      next = await s.subscriptions.create(
        {
          customer,
          items: [{ price, quantity: 1 }],
          default_payment_method: pm,
          // Charge now or fail: a declined card creates nothing and changes nothing.
          payment_behavior: "error_if_incomplete",
          metadata: { org_id: company.id, plan: "unlimited", switched_from: old.id },
        },
        // Same old subscription + same card = same request: retries never create a second subscription.
        { idempotencyKey: `switch-unlimited-${old.id}-${pm}` },
      );
    } catch (err) {
      const e = err as { type?: string; code?: string; decline_code?: string; message?: string };
      if (e.type === "StripeCardError" || e.code === "card_declined") {
        throw new ServiceError("Your card was declined, so nothing changed. Update it with Manage payment and try again.", 402, { code: "card_declined" });
      }
      throw err;
    }
  }
  // Unlimited is active: point the company at it right away (later counts are Unlimited, not per item).
  await syncSubscriptionById(next.id, company.id);
  // Pay-per-item usage counted before the switch reaches Stripe before that plan winds down.
  await reportPendingUsage(500, company.id);
  // The old plan stops renewing and sends its final usage invoice at the end of its period.
  if (!old.cancel_at_period_end) {
    await s.subscriptions.update(old.id, { cancel_at_period_end: true, metadata: { ...old.metadata, switched_to: next.id } }, { idempotencyKey: `switch-wind-down-${old.id}` });
  }
  await (await getRepo()).logActivity({ workspace_id: company.id, sale_id: null, item_id: null, type: "plan_changed", message: "Switched to Unlimited", metadata: { from: "per_item", subscription: next.id } });
  return { switched: "now" as const, plan: "unlimited" as const };
}

async function scheduleSwitchToPerItem(company: Workspace) {
  const s = stripe();
  const existing = await pendingSwitch(company);
  if (existing) return { switched: "scheduled" as const, plan: "per_item" as const, at: existing.at }; // already scheduled: nothing more to do
  const sub = await s.subscriptions.retrieve(company.stripe_subscription_id!, { expand: ["schedule"] });
  if (sub.schedule) throw new ServiceError("A plan change is already in progress. Refresh and try again.", 409);
  const ending = endsAt(sub);
  if (ending) throw new ServiceError(`This plan is set to end on ${fmtDate(ending)}. Undo the cancellation with Manage payment before switching.`, 409, { code: "plan_ending" });
  // Stripe allows only one schedule per subscription, so a repeated request can't create a second one.
  const schedule = await s.subscriptionSchedules.create({ from_subscription: sub.id });
  const current = schedule.phases[schedule.phases.length - 1];
  await s.subscriptionSchedules.update(schedule.id, {
    end_behavior: "release",
    proration_behavior: "none",
    metadata: { org_id: company.id, purpose: "switch_to_per_item" },
    phases: [
      // Keep the paid Unlimited month exactly as it is.
      { items: current.items.map((i) => ({ price: priceIdOf(i.price)!, quantity: i.quantity ?? 1 })), start_date: current.start_date, end_date: current.end_date, proration_behavior: "none" },
      // Then pay per item (metered: no quantity, billed monthly in arrears).
      { items: [{ price: priceEnv("STRIPE_PRICE_PER_ITEM") }], duration: { interval: "month", interval_count: 1 }, proration_behavior: "none" },
    ],
  });
  await (await getRepo()).logActivity({ workspace_id: company.id, sale_id: null, item_id: null, type: "plan_change_scheduled", message: `Switch to pay per item scheduled for ${fmtDate(current.end_date)}`, metadata: { schedule: schedule.id } });
  return { switched: "scheduled" as const, plan: "per_item" as const, at: current.end_date };
}

/** Undo a scheduled switch to pay per item: Unlimited simply continues. */
export function keepUnlimited(company: Workspace) {
  return withBillingLock(company.id, async () => {
    assertCanSwitch(company);
    const pending = await pendingSwitch(company);
    if (!pending) return { kept: true };
    await stripe().subscriptionSchedules.release(pending.scheduleId);
    await (await getRepo()).logActivity({ workspace_id: company.id, sale_id: null, item_id: null, type: "plan_change_canceled", message: "Kept Unlimited (scheduled switch canceled)", metadata: {} });
    return { kept: true };
  });
}
