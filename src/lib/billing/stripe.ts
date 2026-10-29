import "server-only";
import Stripe from "stripe";
import { PRICING_CHOICES, type PricingChoiceId } from "@/config/plans";
import type { RequestContext } from "../auth/context";
import { getRepo } from "../db";
import { billingEnabled, env, isStripeConfigured } from "../env";
import { ServiceError } from "../errors";
import type { ItemUsage, PlanId, SubscriptionStatus, Workspace } from "../types";
import { paidCoverage } from "./entitlements";

/**
 * Stripe billing for the two pricing choices: unlimited ($99/month) and pay
 * per item ($0.10, a metered price fed by a Billing Meter). Stripe is the
 * source of truth for subscriptions: webhooks look up each subscription's
 * current state and copy it onto the company. Nothing here runs unless
 * BILLING_ENABLED=true on this server.
 */
let client: Stripe | null = null;
export function stripe(): Stripe {
  if (!isStripeConfigured()) throw new ServiceError("Billing isn't configured on this server.", 503);
  client ??= new Stripe(env.stripeSecretKey);
  return client;
}

const priceEnv = (name: string | undefined) => (name ? process.env[name]?.trim() || "" : "");
/** Stripe Billing Meter event name for pay-per-item usage. */
export const METER_EVENT = process.env.STRIPE_METER_EVENT?.trim() || "analyzed_items";

export const isStripeTestMode = () => env.stripeSecretKey.startsWith("sk_test_") || env.stripeSecretKey.startsWith("rk_test_");

/** The live website must use live keys: test (sandbox) payments can't unlock real service there. */
function assertModeAllowed() {
  if (process.env.VERCEL_ENV === "production" && isStripeTestMode() && process.env.ALLOW_STRIPE_TEST_MODE?.trim() !== "true") {
    throw new ServiceError("Payments on this site need live Stripe keys. (It's set up with test keys.)", 503);
  }
}

function planForPrice(priceId: string | undefined): PlanId | null {
  for (const c of PRICING_CHOICES) if (priceId && priceEnv(c.stripePriceEnv) === priceId) return c.id;
  return null;
}

/** Choices the owner can buy right now (billing on, Stripe set up, prices configured). */
export function availableChoices(): PricingChoiceId[] {
  if (!billingEnabled() || !isStripeConfigured()) return [];
  return PRICING_CHOICES.filter((c) => priceEnv(c.stripePriceEnv)).map((c) => c.id);
}

const hasSubscription = (company: Workspace) =>
  Boolean(company.stripe_subscription_id) && ["active", "past_due", "incomplete"].includes(company.subscription_status);

/** Start Stripe Checkout for one of the two choices. */
export async function startCheckout(ctx: RequestContext, company: Workspace, choice: PricingChoiceId, origin: string): Promise<{ url: string }> {
  if (!billingEnabled()) throw new ServiceError("Billing isn't part of this release.", 404);
  assertModeAllowed();
  if (company.is_demo) throw new ServiceError("The sample company can't subscribe.");
  const option = PRICING_CHOICES.find((c) => c.id === choice)!;
  const price = priceEnv(option.stripePriceEnv);
  if (!price) throw new ServiceError(`${option.name} isn't set up on this server yet.`, 503);
  if (paidCoverage(company) === choice) throw new ServiceError(`You're already on ${option.name}.`, 409);
  if (hasSubscription(company)) throw new ServiceError("You already have a plan. Switch plans or update your card with Manage payment.", 409);

  const s = stripe();
  let customer = company.stripe_customer_id;
  if (!customer) {
    const c = await s.customers.create({ name: company.name, email: ctx.email, metadata: { org_id: company.id } }, { idempotencyKey: `customer-${company.id}` });
    customer = c.id;
    await (await getRepo()).updateWorkspace(company.id, { stripe_customer_id: customer });
  }
  const session = await s.checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: company.id,
    // Unlimited is a flat monthly price; pay-per-item is metered, so it has no quantity.
    line_items: [choice === "unlimited" ? { price, quantity: 1 } : { price }],
    subscription_data: { metadata: { org_id: company.id, plan: choice } },
    metadata: { org_id: company.id, plan: choice },
    success_url: `${origin}/billing?checkout=success`,
    cancel_url: `${origin}/billing?checkout=canceled`,
  });
  if (!session.url) throw new ServiceError("Stripe didn't return a checkout link. Try again.", 502);
  return { url: session.url };
}

/** Stripe's customer portal: update the card, see invoices, switch or cancel the plan. */
export async function portalUrl(company: Workspace, origin: string) {
  if (!billingEnabled()) throw new ServiceError("Billing isn't part of this release.", 404);
  assertModeAllowed();
  if (!company.stripe_customer_id) throw new ServiceError("Choose a plan first.");
  const session = await stripe().billingPortal.sessions.create({ customer: company.stripe_customer_id, return_url: `${origin}/billing` });
  return session.url;
}

function mapStatus(s: Stripe.Subscription.Status): SubscriptionStatus | "ended" {
  if (s === "active" || s === "trialing") return "active";
  if (s === "past_due" || s === "unpaid") return "past_due";
  if (s === "incomplete" || s === "paused") return "incomplete";
  return "ended"; // canceled, incomplete_expired
}

const customerId = (c: string | Stripe.Customer | Stripe.DeletedCustomer | null) => (c ? (typeof c === "string" ? c : c.id) : null);

/**
 * Copy a subscription's CURRENT state onto its company. Always re-reads the
 * subscription from Stripe, so events arriving late or out of order can't
 * overwrite newer state. An ended subscription returns the company to the free
 * start (used free items stay used); existing work is never locked.
 */
export async function syncSubscriptionById(subscriptionId: string, fallbackOrgId?: string | null) {
  const sub = await stripe().subscriptions.retrieve(subscriptionId);
  const repo = await getRepo();
  const orgId = sub.metadata?.org_id || fallbackOrgId || null;
  const cust = customerId(sub.customer);
  const company = orgId ? await repo.getWorkspace(orgId) : (await repo.listWorkspaces()).find((w) => w.stripe_customer_id === cust) ?? null;
  if (!company || company.is_demo) return null;
  // Only the company's current subscription (or its first) may change its plan.
  if (company.stripe_subscription_id && company.stripe_subscription_id !== sub.id && company.subscription_status === "active") return company;

  const status = mapStatus(sub.status);
  if (status === "ended") {
    if (company.stripe_subscription_id && company.stripe_subscription_id !== sub.id) return company;
    return repo.updateWorkspace(company.id, { plan: "trial", subscription_status: "trialing", stripe_subscription_id: null, stripe_customer_id: cust, current_period_start: null, current_period_end: null });
  }
  const items = sub.items.data;
  const planItem = items.find((i) => planForPrice(i.price.id));
  const plan = planItem ? planForPrice(planItem.price.id)! : company.plan;
  const periodStart = planItem?.current_period_start ?? items[0]?.current_period_start;
  const periodEnd = planItem?.current_period_end ?? items[0]?.current_period_end;
  return repo.updateWorkspace(company.id, {
    plan,
    subscription_status: status,
    stripe_subscription_id: sub.id,
    stripe_customer_id: cust,
    current_period_start: periodStart ? new Date(periodStart * 1000).toISOString() : company.current_period_start,
    current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : company.current_period_end,
  });
}

function invoiceSubscription(inv: Stripe.Invoice): string | null {
  const ref = inv.parent?.subscription_details?.subscription;
  return ref ? (typeof ref === "string" ? ref : ref.id) : null;
}

/**
 * Verified webhook: the raw body and signature must match STRIPE_WEBHOOK_SECRET.
 * While billing is off on this server, events are acknowledged and ignored, so
 * no sandbox or stray subscription can change a company here.
 */
export async function handleWebhook(rawBody: string, signature: string | null) {
  if (!billingEnabled()) return { received: true, ignored: "billing is off on this server" };
  if (!env.stripeWebhookSecret) throw new ServiceError("Webhook secret not configured.", 503);
  if (!signature) throw new ServiceError("Missing signature.", 400);
  let event: Stripe.Event;
  try {
    event = await stripe().webhooks.constructEventAsync(rawBody, signature, env.stripeWebhookSecret);
  } catch {
    throw new ServiceError("Invalid signature.", 400);
  }
  if (event.livemode === isStripeTestMode()) return { received: true, type: event.type, ignored: "event mode doesn't match this server's keys" };
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object;
      if (session.mode === "subscription" && session.subscription) {
        await syncSubscriptionById(typeof session.subscription === "string" ? session.subscription : session.subscription.id, session.client_reference_id);
      }
      break;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      await syncSubscriptionById(event.data.object.id);
      break;
    case "invoice.paid":
    case "invoice.payment_failed": {
      // The subscription's own status says whether payment is current (past_due after a failure, active once paid).
      const sub = invoiceSubscription(event.data.object);
      if (sub) await syncSubscriptionById(sub);
      break;
    }
  }
  return { received: true, type: event.type };
}

/**
 * Report one pay-per-item item to Stripe's meter. The meter event's identifier
 * is the usage row's id, so a retry can never bill the same item twice. Left
 * unreported (and retried by the queue tick) if Stripe can't be reached.
 */
export async function reportItemUsage(ws: Workspace, row: ItemUsage) {
  if (row.charge !== "per_item" || row.status !== "counted" || row.stripe_reported_at) return false;
  if (!billingEnabled() || !isStripeConfigured() || !ws.stripe_customer_id || ws.is_demo) return false;
  const at = Date.parse(row.counted_at ?? row.reserved_at);
  if (Date.now() - at > 34 * 86_400_000) {
    console.error("pay-per-item usage too old for Stripe's meter; bill it manually", row.id);
    return false;
  }
  const repo = await getRepo();
  try {
    await stripe().billing.meterEvents.create({
      event_name: METER_EVENT,
      identifier: `item_usage_${row.id}`,
      timestamp: Math.floor(at / 1000),
      payload: { stripe_customer_id: ws.stripe_customer_id, value: "1" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // Already reported earlier (identifiers are unique): treat as done.
    if (!/identifier/i.test(message) || !/already|duplicate|exist|unique/i.test(message)) {
      console.error("couldn't report pay-per-item usage", row.id, message);
      return false;
    }
  }
  await repo.updateRow("item_usage", row.id, { stripe_reported_at: new Date().toISOString() });
  return true;
}

/** Retry pay-per-item usage that hasn't reached Stripe yet (queue tick). */
export async function reportPendingUsage(limit = 500) {
  if (!billingEnabled() || !isStripeConfigured()) return 0;
  const repo = await getRepo();
  const rows = await repo.selectRows("item_usage", { match: { charge: "per_item", status: "counted", stripe_reported_at: null }, limit });
  const companies = new Map<string, Workspace | null>();
  let reported = 0;
  for (const row of rows) {
    if (!companies.has(row.org_id)) companies.set(row.org_id, await repo.getWorkspace(row.org_id));
    const ws = companies.get(row.org_id);
    if (ws && (await reportItemUsage(ws, row))) reported += 1;
  }
  return reported;
}
