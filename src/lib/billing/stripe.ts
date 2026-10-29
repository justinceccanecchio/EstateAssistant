import "server-only";
import Stripe from "stripe";
import { PRICING_CHOICES, type PricingChoiceId } from "@/config/plans";
import type { RequestContext } from "../auth/context";
import { getRepo } from "../db";
import { billingEnabled, env, isStripeConfigured } from "../env";
import { ServiceError } from "../errors";
import type { ItemUsage, PlanId, SubscriptionStatus, Workspace } from "../types";
import { paidCoverage } from "./entitlements";
import { withBillingLock } from "./lock";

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

export const priceEnv = (name: string | undefined) => (name ? process.env[name]?.trim() || "" : "");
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
  if (hasSubscription(company)) throw new ServiceError("You already have a plan. Change it under Change plan on this page.", 409);
  return withBillingLock(company.id, () => createCheckoutSession(ctx, company, choice, price, origin));
}

async function createCheckoutSession(ctx: RequestContext, stale: Workspace, choice: PricingChoiceId, price: string, origin: string): Promise<{ url: string }> {
  // Re-check under the lock: another server may have just finished a purchase.
  const company = (await (await getRepo()).getWorkspace(stale.id)) ?? stale;
  if (hasSubscription(company)) throw new ServiceError("You already have a plan. Change it under Change plan on this page.", 409);
  const s = stripe();
  let customer = company.stripe_customer_id;
  if (!customer) {
    const c = await s.customers.create({ name: company.name, email: ctx.email, metadata: { org_id: company.id } }, { idempotencyKey: `customer-${company.id}` });
    customer = c.id;
    await (await getRepo()).updateWorkspace(company.id, { stripe_customer_id: customer });
  }
  // Only one payable checkout at a time: an older unpaid one (another tab or device) is expired,
  // so two can't both be paid into two subscriptions.
  for (const open of (await s.checkout.sessions.list({ customer, status: "open", limit: 20 })).data) {
    await s.checkout.sessions.expire(open.id).catch(() => undefined);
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

/** Stripe's customer portal: update the card, see invoices, cancel. (Plan switching is in the app: see switch.ts.) */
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
  // Only the company's current subscription (or its first) may change its plan, except the
  // subscription an in-app switch just created to replace it.
  const replacesCurrent = sub.metadata?.switched_from && sub.metadata.switched_from === company.stripe_subscription_id;
  if (company.stripe_subscription_id && company.stripe_subscription_id !== sub.id && company.subscription_status === "active" && !replacesCurrent) {
    if (mapStatus(sub.status) === "active" && !sub.cancel_at_period_end && !sub.metadata?.switched_to) {
      console.error(`second active subscription ${sub.id} for company ${company.id} (current ${company.stripe_subscription_id}); not adopted — review in Stripe`);
    }
    return company;
  }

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
  // Without a signing secret (and billing off) there is nothing to check or do.
  if (!env.stripeWebhookSecret) {
    if (!billingEnabled()) return { received: true, ignored: "billing is off on this server" };
    throw new ServiceError("Webhook secret not configured.", 503);
  }
  // The signature is always verified when a secret is set, even with billing off, so a test
  // delivery proves this server's secret matches the Stripe destination.
  if (!signature) throw new ServiceError("Missing signature.", 400);
  let event: Stripe.Event;
  try {
    // Verifying a signature needs only the signing secret, not a working API key.
    event = await (client ?? new Stripe(env.stripeSecretKey || "sk_unused")).webhooks.constructEventAsync(rawBody, signature, env.stripeWebhookSecret);
  } catch {
    throw new ServiceError("Invalid signature.", 400);
  }
  if (!billingEnabled()) {
    return { received: true, type: event.type, livemode: event.livemode, signatureVerified: true, ignored: "billing is off on this server" };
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
export async function reportPendingUsage(limit = 500, orgId?: string) {
  if (!billingEnabled() || !isStripeConfigured()) return 0;
  const repo = await getRepo();
  const rows = await repo.selectRows("item_usage", { match: { charge: "per_item", status: "counted", stripe_reported_at: null, ...(orgId ? { org_id: orgId } : {}) }, limit });
  const companies = new Map<string, Workspace | null>();
  let reported = 0;
  for (const row of rows) {
    if (!companies.has(row.org_id)) companies.set(row.org_id, await repo.getWorkspace(row.org_id));
    const ws = companies.get(row.org_id);
    if (ws && (await reportItemUsage(ws, row))) reported += 1;
  }
  return reported;
}

const REQUIRED_EVENTS = [
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.payment_failed",
  "invoice.paid",
];

export interface SetupCheck {
  label: string;
  ok: boolean;
  detail: string;
}

/**
 * Read-only check of this server's Stripe setup, for platform admins. Uses
 * the server's own key; never returns secrets, and creates nothing.
 */
export async function checkStripeSetup(webhookUrl: string): Promise<{ mode: "live" | "test" | "none"; checks: SetupCheck[] }> {
  const checks: SetupCheck[] = [];
  const add = (label: string, ok: boolean, detail: string) => checks.push({ label, ok, detail });
  if (!isStripeConfigured()) {
    add("Stripe secret key", false, "STRIPE_SECRET_KEY isn't set.");
    return { mode: "none", checks };
  }
  const mode = isStripeTestMode() ? "test" : "live";
  add("Stripe key mode", true, mode === "live" ? "Live key" : "Test (sandbox) key");
  add("Billing switch", true, billingEnabled() ? "BILLING_ENABLED=true (payments ON)" : "BILLING_ENABLED is not true (payments off)");
  add("Webhook signing secret", Boolean(env.stripeWebhookSecret), env.stripeWebhookSecret ? "Set (value not shown)" : "STRIPE_WEBHOOK_SECRET isn't set.");
  const s = stripe();
  const safe = async <T>(label: string, fn: () => Promise<T>) => {
    try {
      return await fn();
    } catch (err) {
      add(label, false, `Couldn't read from Stripe: ${err instanceof Error ? err.message.slice(0, 160) : "error"}`);
      return null;
    }
  };

  const account = await safe("Stripe account", () => s.accounts.retrieveCurrent());
  if (account) add("Stripe account", Boolean(account.charges_enabled), account.charges_enabled ? `Can accept payments (${account.country ?? "?"})` : "This account can't accept payments yet (finish activation in Stripe).");

  const unlimitedId = priceEnv("STRIPE_PRICE_UNLIMITED");
  if (!unlimitedId) add("Unlimited price", false, "STRIPE_PRICE_UNLIMITED isn't set.");
  else {
    const p = await safe("Unlimited price", () => s.prices.retrieve(unlimitedId));
    if (p) {
      const good = p.active && p.livemode === (mode === "live") && p.currency === "usd" && p.unit_amount === 9900 && p.recurring?.interval === "month" && p.recurring.interval_count === 1 && p.recurring.usage_type === "licensed";
      add("Unlimited price", good, `${p.active ? "active" : "INACTIVE"}, ${p.livemode ? "live" : "test"}, ${(p.unit_amount ?? 0) / 100} ${p.currency.toUpperCase()} every ${p.recurring?.interval_count ?? "?"} ${p.recurring?.interval ?? "?"}, ${p.recurring?.usage_type ?? "?"} (want 99 USD every 1 month, licensed)`);
    }
  }

  const perItemId = priceEnv("STRIPE_PRICE_PER_ITEM");
  let meterId: string | null = null;
  if (!perItemId) add("Pay-per-item price", false, "STRIPE_PRICE_PER_ITEM isn't set.");
  else {
    const p = await safe("Pay-per-item price", () => s.prices.retrieve(perItemId));
    if (p) {
      meterId = p.recurring?.meter ?? null;
      const amount = p.unit_amount_decimal ?? String(p.unit_amount ?? "");
      const good = p.active && p.livemode === (mode === "live") && p.currency === "usd" && Number(amount) === 10 && p.billing_scheme === "per_unit" && p.recurring?.interval === "month" && p.recurring.interval_count === 1 && p.recurring.usage_type === "metered" && Boolean(meterId);
      add("Pay-per-item price", good, `${p.active ? "active" : "INACTIVE"}, ${p.livemode ? "live" : "test"}, ${Number(amount) / 100} ${p.currency.toUpperCase()} per unit, ${p.billing_scheme}, every ${p.recurring?.interval_count ?? "?"} ${p.recurring?.interval ?? "?"}, ${p.recurring?.usage_type ?? "?"}${meterId ? ", linked to a meter" : ", NO meter"} (want 0.10 USD per unit, metered monthly)`);
    }
  }
  if (meterId) {
    const m = await safe("Usage meter", () => s.billing.meters.retrieve(meterId!));
    if (m) {
      const good = m.status === "active" && m.event_name === METER_EVENT && m.default_aggregation.formula === "sum" && m.value_settings?.event_payload_key === "value" && m.customer_mapping?.event_payload_key === "stripe_customer_id";
      add("Usage meter", good, `${m.status}, event "${m.event_name}" (app sends "${METER_EVENT}"), ${m.default_aggregation.formula}, value key "${m.value_settings?.event_payload_key}", customer key "${m.customer_mapping?.event_payload_key}"`);
    }
  }

  // In-app switching (Plan & usage → Change plan) needs both prices valid, in one currency, billed monthly.
  if (unlimitedId && perItemId) {
    const [u, p] = await Promise.all([safe("In-app plan switching", () => s.prices.retrieve(unlimitedId)), safe("In-app plan switching", () => s.prices.retrieve(perItemId))]);
    if (u && p) {
      const ready = u.active && p.active && u.currency === p.currency && u.recurring?.interval === "month" && p.recurring?.interval === "month" && u.livemode === p.livemode && Boolean(p.recurring?.meter);
      add("In-app plan switching", ready, ready ? "ready: to Unlimited starts immediately; to pay per item starts when the paid month ends" : "both prices must be active, monthly, in the same currency and mode, with the per-item price on a meter");
    }
  }

  const endpoints = await safe("Webhook destination", () => s.webhookEndpoints.list({ limit: 100 }));
  if (endpoints) {
    const w = endpoints.data.find((e) => e.url === webhookUrl);
    if (!w) add("Webhook destination", false, `No webhook destination for ${webhookUrl} in this ${mode} account.`);
    else {
      const missing = REQUIRED_EVENTS.filter((e) => !w.enabled_events.includes(e) && !w.enabled_events.includes("*"));
      add("Webhook destination", w.status === "enabled" && !missing.length, `${w.status}, API version ${w.api_version ?? "account default"}${missing.length ? `, missing events: ${missing.join(", ")}` : ", all 6 events subscribed"}`);
    }
  }

  const portal = await safe("Customer portal", () => s.billingPortal.configurations.list({ is_default: true, limit: 1 }));
  if (portal) {
    const c = portal.data[0];
    if (!c) add("Customer portal", false, "No customer portal configuration saved yet (Settings → Billing → Customer portal → Save).");
    else {
      const f = c.features;
      add("Portal: update card and invoices", f.payment_method_update.enabled && f.invoice_history.enabled, `payment method update ${f.payment_method_update.enabled ? "on" : "OFF"}, invoice history ${f.invoice_history.enabled ? "on" : "OFF"}`);
      add("Portal: cancel", f.subscription_cancel.enabled, f.subscription_cancel.enabled ? `on (${f.subscription_cancel.mode})` : "OFF");
      add("Portal: plan switching", true, f.subscription_update.enabled ? "on (not needed: plans are switched in the app)" : "off (expected: plans are switched in the app)");
    }
  }
  return { mode, checks };
}
