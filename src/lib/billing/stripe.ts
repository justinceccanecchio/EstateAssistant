import "server-only";
import Stripe from "stripe";
import { OVERAGE, PLANS } from "@/config/plans";
import type { RequestContext } from "../auth/context";
import { getRepo } from "../db";
import { env, isDemoMode, isStripeConfigured } from "../env";
import { ServiceError } from "../errors";
import type { PlanId, SubscriptionStatus, Workspace } from "../types";
import { planFor, usageFor } from "./entitlements";

/**
 * Stripe billing (test mode during the prototype). Stripe is the source of
 * truth for subscription state; webhooks copy it onto the company row.
 * Without Stripe keys, local demo mode offers a clearly labeled simulator.
 */
let client: Stripe | null = null;
export function stripe(): Stripe {
  if (!isStripeConfigured()) throw new ServiceError("Billing isn't configured on this server.", 503);
  client ??= new Stripe(env.stripeSecretKey);
  return client;
}

const priceEnv = (name: string | undefined) => (name ? process.env[name]?.trim() || "" : "");
export const METER_EVENT = process.env.STRIPE_METER_EVENT?.trim() || "analyzed_items";

function planForPrice(priceId: string | undefined): PlanId | null {
  for (const p of Object.values(PLANS)) if (p.stripePriceEnv && priceEnv(p.stripePriceEnv) === priceId) return p.id;
  return null;
}

export async function startCheckout(ctx: RequestContext, company: Workspace, planId: PlanId, origin: string): Promise<{ url: string; simulated?: boolean }> {
  const plan = PLANS[planId];
  if (!plan?.stripePriceEnv) throw new ServiceError("Contact us for this plan.");
  if (!isStripeConfigured()) {
    if (!isDemoMode()) throw new ServiceError("Billing isn't configured on this server.", 503);
    await simulate(company, { plan: planId, status: "active" });
    return { url: "/billing?simulated=1", simulated: true };
  }
  const price = priceEnv(plan.stripePriceEnv);
  if (!price) throw new ServiceError(`Set ${plan.stripePriceEnv} to the Stripe price id for ${plan.name}.`, 503);
  const s = stripe();
  let customer = company.stripe_customer_id;
  if (!customer) {
    const c = await s.customers.create({ name: company.name, email: ctx.email, metadata: { org_id: company.id } });
    customer = c.id;
    const repo = await getRepo();
    await repo.updateWorkspace(company.id, { stripe_customer_id: customer });
  }
  const overagePrice = priceEnv(OVERAGE.stripePriceEnv);
  const session = await s.checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: company.id,
    line_items: [{ price, quantity: 1 }, ...(overagePrice ? [{ price: overagePrice }] : [])],
    subscription_data: { metadata: { org_id: company.id } },
    success_url: `${origin}/billing?checkout=success`,
    cancel_url: `${origin}/billing?checkout=canceled`,
    allow_promotion_codes: true,
  });
  if (!session.url) throw new ServiceError("Stripe didn't return a checkout link. Try again.", 502);
  return { url: session.url };
}

export async function portalUrl(company: Workspace, origin: string) {
  if (!company.stripe_customer_id) throw new ServiceError("Choose a plan first.");
  const session = await stripe().billingPortal.sessions.create({ customer: company.stripe_customer_id, return_url: `${origin}/billing` });
  return session.url;
}

function mapStatus(s: Stripe.Subscription.Status): SubscriptionStatus {
  if (s === "active" || s === "trialing") return "active";
  if (s === "past_due" || s === "unpaid" || s === "incomplete") return "past_due";
  return "canceled";
}

/** Copy a Stripe subscription onto the company. */
export async function syncSubscription(sub: Stripe.Subscription) {
  const repo = await getRepo();
  const orgId = sub.metadata?.org_id;
  const byCustomer = orgId ? null : (await repo.listWorkspaces()).find((w) => w.stripe_customer_id === (typeof sub.customer === "string" ? sub.customer : sub.customer.id));
  const company = orgId ? await repo.getWorkspace(orgId) : byCustomer;
  if (!company) return null;
  const items = sub.items.data;
  const planItem = items.find((i) => planForPrice(i.price.id));
  const plan = planItem ? planForPrice(planItem.price.id)! : company.plan;
  const periodStart = planItem?.current_period_start ?? items[0]?.current_period_start;
  const periodEnd = planItem?.current_period_end ?? items[0]?.current_period_end;
  return repo.updateWorkspace(company.id, {
    plan,
    subscription_status: mapStatus(sub.status),
    stripe_subscription_id: sub.id,
    stripe_customer_id: typeof sub.customer === "string" ? sub.customer : sub.customer.id,
    current_period_start: periodStart ? new Date(periodStart * 1000).toISOString() : company.current_period_start,
    current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : company.current_period_end,
  });
}

/** Verified webhook: the raw body and signature must match STRIPE_WEBHOOK_SECRET. */
export async function handleWebhook(rawBody: string, signature: string | null) {
  if (!env.stripeWebhookSecret) throw new ServiceError("Webhook secret not configured.", 503);
  if (!signature) throw new ServiceError("Missing signature.", 400);
  let event: Stripe.Event;
  try {
    event = await stripe().webhooks.constructEventAsync(rawBody, signature, env.stripeWebhookSecret);
  } catch {
    throw new ServiceError("Invalid signature.", 400);
  }
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object;
      if (session.subscription) {
        const sub = await stripe().subscriptions.retrieve(typeof session.subscription === "string" ? session.subscription : session.subscription.id);
        if (!sub.metadata?.org_id && session.client_reference_id) sub.metadata = { ...sub.metadata, org_id: session.client_reference_id };
        await syncSubscription(sub);
      }
      break;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      await syncSubscription(event.data.object);
      break;
    case "invoice.payment_failed": {
      const inv = event.data.object;
      const customer = typeof inv.customer === "string" ? inv.customer : inv.customer?.id;
      const repo = await getRepo();
      const company = (await repo.listWorkspaces()).find((w) => w.stripe_customer_id === customer);
      if (company) await repo.updateWorkspace(company.id, { subscription_status: "past_due" });
      break;
    }
  }
  return { received: true, type: event.type };
}

/**
 * Report one analyzed item past the allowance to Stripe's usage meter.
 * Best-effort: failures are logged, never shown to the operator mid-sale.
 */
export async function reportOverageIfNeeded(company: Workspace) {
  if (company.is_demo || !isStripeConfigured() || !company.stripe_customer_id || !company.overage_allowed || company.plan === "trial") return;
  try {
    const usage = await usageFor(company);
    if (usage.analyzed <= usage.allowance) return;
    await stripe().billing.meterEvents.create({ event_name: METER_EVENT, payload: { stripe_customer_id: company.stripe_customer_id, value: "1" } });
  } catch (err) {
    console.error("overage report failed", err);
  }
}

/** Local demo mode only: change the company's plan/status without Stripe. */
export async function simulate(company: Workspace, input: { plan?: PlanId; status: SubscriptionStatus | "trial_expired" }) {
  if (!isDemoMode()) throw new ServiceError("The billing simulator only works in local demo mode.", 403);
  const repo = await getRepo();
  const now = Date.now();
  if (input.status === "trial_expired") return repo.updateWorkspace(company.id, { plan: "trial", subscription_status: "trialing", trial_ends_at: new Date(now - 1000).toISOString() });
  if (input.status === "trialing") return repo.updateWorkspace(company.id, { plan: "trial", subscription_status: "trialing", trial_ends_at: new Date(now + 14 * 86_400_000).toISOString() });
  return repo.updateWorkspace(company.id, {
    plan: input.plan ?? (company.plan === "trial" ? "professional" : company.plan),
    subscription_status: input.status,
    current_period_start: new Date(now).toISOString(),
    current_period_end: new Date(now + 30 * 86_400_000).toISOString(),
  });
}

export { planFor };
