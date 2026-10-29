import { Check } from "lucide-react";
import { BILLING_SETUP_COMING, FREE_OFFER, ITEM_COUNT_NOTE, PRICING_CHOICES } from "@/config/plans";
import { ChoosePlanButton, PortalButton } from "@/components/billing/billing-client";
import { PlanSwitcher } from "@/components/billing/plan-switcher";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { getCompany, requirePageContext } from "@/lib/auth/context";
import { accessState, planName, usageSummary } from "@/lib/billing/entitlements";
import { availableChoices } from "@/lib/billing/stripe";
import { planStatus } from "@/lib/billing/switch";
import { billingEnabled, isStripeConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";
export const metadata = { title: "Plan & usage" };

export default async function PlanAndUsagePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requirePageContext("billing");
  const sp = await searchParams;
  const canBuy = new Set(availableChoices());
  const company = await getCompany(ctx.workspaceId);
  const usage = await usageSummary(company);
  const access = accessState(company);
  const pct = Math.min(100, Math.round((usage.freeUsed / usage.limit) * 100));
  const paidCounted = usage.perItemCounted + usage.unlimitedCounted + usage.legacyCounted;
  const canSwitch = billingEnabled() && isStripeConfigured() && company.subscription_status === "active" && (usage.coverage === "per_item" || usage.coverage === "unlimited");
  const status = canSwitch ? await planStatus(company).catch(() => ({ pending: null, endsAt: null })) : { pending: null, endsAt: null };
  const pending = status.pending;
  const fmtDay = (unix: number) => new Date(unix * 1000).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Plan &amp; usage</h1>
        <p className="mt-1 text-sm text-stone-600">{FREE_OFFER}</p>
      </div>
      {sp.checkout === "success" ? (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900" data-testid="checkout-success">
          Thanks! Your payment is being confirmed. This page shows your plan within a minute; refresh if it doesn&apos;t.
        </p>
      ) : null}
      {sp.checkout === "canceled" ? <p className="rounded-lg bg-stone-100 px-3 py-2 text-sm text-stone-700">Checkout was canceled. Nothing was charged.</p> : null}
      {access.message ? <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-900" data-testid="payment-failed">{access.message}</p> : null}

      <Card>
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              {planName(company)} {usage.coverage ? <Badge tone="green">Active</Badge> : <Badge tone="blue">Free items</Badge>}
            </span>
          }
          description={usage.coverage === "legacy" ? "An earlier plan, kept as agreed." : null}
          action={company.stripe_customer_id && isStripeConfigured() && billingEnabled() ? <PortalButton /> : null}
        />
        <div className="space-y-4 p-4 sm:p-5">
          {usage.exempt ? (
            <p className="text-sm text-stone-600">The sample company isn&apos;t metered.</p>
          ) : (
            <>
              <div>
                <p className="text-2xl font-semibold tabular-nums text-stone-900" data-testid="usage-count">
                  {usage.freeUsed} of {usage.limit} <span className="text-base font-normal text-stone-500">free items used</span>
                </p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-stone-100" role="progressbar" aria-valuemin={0} aria-valuemax={usage.limit} aria-valuenow={usage.freeUsed} aria-label="Free items used">
                  <div className={`h-full rounded-full ${usage.needsChoice ? "bg-red-600" : pct >= 80 ? "bg-amber-500" : "bg-brand-600"}`} style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-2 text-sm text-stone-600">
                  {usage.freeRemaining > 0 ? `${usage.freeRemaining} free item${usage.freeRemaining === 1 ? "" : "s"} left.` : "All free items used."}
                  {usage.freeInProgress ? ` ${usage.freeInProgress} of the used items are being analyzed now; any that fail are given back.` : ""}
                </p>
                {paidCounted ? (
                  <p className="mt-1 text-sm text-stone-600" data-testid="paid-count">
                    {paidCounted.toLocaleString()} more item{paidCounted === 1 ? "" : "s"} analyzed under your plan
                    {usage.perItemCounted ? ` (${usage.perItemCounted.toLocaleString()} billed at $0.10 each, on your monthly Stripe invoice)` : ""}.
                  </p>
                ) : null}
              </div>
              <p className="text-xs text-stone-500">{ITEM_COUNT_NOTE} Pricing by hand, estimates, selling and settlement are never metered.</p>
            </>
          )}
        </div>
      </Card>

      {canSwitch ? (
        <section aria-labelledby="change-heading" className="space-y-3" data-testid="change-plan">
          <h2 id="change-heading" className="text-lg font-semibold text-stone-900">
            Change plan
          </h2>
          <Card className="p-5">
            {status.endsAt ? (
              <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950" data-testid="plan-ending">
                Your {planName(company)} plan is canceled and ends on <strong>{fmtDay(status.endsAt)}</strong>. It stays active until then; after that, new items need a plan choice again.
                {usage.coverage === "unlimited" ? " To switch to pay per item instead, first undo the cancellation with Manage payment." : ""}
              </p>
            ) : null}
            {status.endsAt && usage.coverage === "unlimited" ? null : (
              <PlanSwitcher current={usage.coverage as "per_item" | "unlimited"} pending={pending ? { at: pending.at } : null} />
            )}
            <p className="mt-3 text-xs text-stone-500">
              Moving to Unlimited starts right away; moving to pay per item starts when your paid Unlimited month ends. You&apos;ll see any charge and the date before you confirm. Update your card, see invoices or cancel with Manage payment.
            </p>
          </Card>
        </section>
      ) : null}

      {!usage.exempt && !usage.coverage ? (
        <section id="choose-plan" aria-labelledby="choose-heading" className="space-y-3" data-testid="pricing-choices">
          <div>
            <h2 id="choose-heading" className="text-lg font-semibold text-stone-900">
              {usage.needsChoice ? "Choose how to continue" : "After your free items"}
            </h2>
            <p className="mt-1 text-sm text-stone-600">
              {usage.needsChoice
                ? "You've used your free items. Pick one of these to analyze more items."
                : "When your free items are used, you'll pick one of these to keep analyzing."}
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {PRICING_CHOICES.map((c) => (
              <Card key={c.id} className="flex flex-col p-5" data-testid={`choice-${c.id}`}>
                <h3 className="font-semibold text-stone-900">{c.name}</h3>
                <p className="mt-1 text-2xl font-semibold text-stone-900">{c.price}</p>
                <p className="mt-1 text-sm text-stone-600">{c.blurb}</p>
                <ul className="mt-3 flex-1 space-y-1.5 text-sm text-stone-700">
                  {c.points.map((p) => (
                    <li key={p} className="flex gap-2">
                      <Check className="mt-0.5 size-4 shrink-0 text-brand-700" aria-hidden /> {p}
                    </li>
                  ))}
                </ul>
                <div className="mt-4">
                  {canBuy.has(c.id) ? (
                    <ChoosePlanButton choice={c.id} label={`Choose ${c.name.toLowerCase()}`} />
                  ) : (
                    <Button className="w-full" variant="secondary" disabled aria-describedby="billing-coming">
                      Available soon
                    </Button>
                  )}
                </div>
              </Card>
            ))}
          </div>
          {canBuy.size ? (
            <p className="text-xs text-stone-500">Payment is handled securely by Stripe. Change plans on this page any time; update your card or cancel with Manage payment.</p>
          ) : (
            <p id="billing-coming" className="rounded-lg bg-stone-100 px-3 py-2 text-sm text-stone-700" data-testid="billing-coming">
              {BILLING_SETUP_COMING}
            </p>
          )}
        </section>
      ) : null}
    </div>
  );
}
