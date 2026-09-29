import { Check } from "lucide-react";
import Link from "next/link";
import { FREE_LIMIT_MESSAGE, FREE_OFFER, ITEM_COUNT_NOTE, OVERAGE, PLANS, SEPARATE_PRICING_ABOVE } from "@/config/plans";
import { BillingSimulator, ChoosePlanButton, OverageToggle, PortalButton } from "@/components/billing/billing-client";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { getCompany, requirePageContext } from "@/lib/auth/context";
import { accessState, overagePolicy, planFor, seatUsage, usageFor } from "@/lib/billing/entitlements";
import { notFound } from "next/navigation";
import { billingEnabled, isDemoMode, isStripeConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";
export const metadata = { title: "Billing" };

const STATUS: Record<string, { label: string; tone: "green" | "amber" | "red" | "blue" }> = {
  active: { label: "Active", tone: "green" },
  trialing: { label: "Free start", tone: "blue" },
  past_due: { label: "Payment failed", tone: "red" },
  canceled: { label: "Canceled", tone: "red" },
};

export default async function BillingPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requirePageContext("billing");
  // Billing is suspended for this release: the page is not offered at all.
  if (!billingEnabled()) notFound();
  const sp = await searchParams;
  const company = await getCompany(ctx.workspaceId);
  const [usage, seats] = await Promise.all([usageFor(company), seatUsage(company)]);
  const plan = planFor(company);
  const access = accessState(company);
  const policy = overagePolicy(company);
  const status = STATUS[company.subscription_status] ?? STATUS.active;
  const pct = Math.min(100, Math.round((usage.analyzed / Math.max(1, usage.allowance)) * 100));
  const stripeOn = isStripeConfigured();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Billing</h1>
        <p className="mt-1 text-sm text-stone-600">Your plan, usage, and payment.</p>
      </div>
      {sp.checkout === "success" ? <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">Thanks! Your subscription is being confirmed—this page updates within a minute.</p> : null}
      {sp.simulated ? <p className="rounded-lg bg-violet-50 px-3 py-2 text-sm text-violet-900">Local mode: plan changed without payment (simulated).</p> : null}
      {!access.writable || access.message ? <p className={`rounded-lg px-3 py-2 text-sm ${access.writable ? "bg-amber-50 text-amber-900" : "bg-red-50 text-red-900"}`}>{access.message}</p> : null}

      <Card>
        <CardHeader title={<span className="flex items-center gap-2">{plan.name} <Badge tone={status.tone}>{status.label}</Badge></span>} description={plan.blurb} action={company.stripe_customer_id && stripeOn ? <PortalButton /> : null} />
        <div className="grid gap-6 p-4 sm:grid-cols-2 sm:p-5">
          <div>
            <p className="text-sm font-medium text-stone-700">{usage.free ? "Free items" : "AI-analyzed items this period"}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums" data-testid="usage-count">
              {usage.free ? (
                <>
                  {Math.min(usage.analyzed, usage.allowance)} of {usage.allowance} <span className="text-base font-normal text-stone-500">free items used</span>
                </>
              ) : (
                <>
                  {usage.analyzed.toLocaleString()} <span className="text-base font-normal text-stone-500">of {usage.allowance.toLocaleString()}</span>
                </>
              )}
            </p>
            <div className="mt-2 h-2.5 rounded-full bg-stone-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Allowance used">
              <div className={`h-full rounded-full ${usage.level === "exceeded" ? "bg-red-500" : usage.level === "warning" ? "bg-amber-500" : "bg-brand-600"}`} style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-1 text-xs text-stone-500">
              {usage.period ? `Resets ${new Date(usage.period.end).toLocaleDateString()}.` : "One time — doesn't reset."}
              {usage.overage ? ` ${usage.overage.toLocaleString()} over the allowance.` : ""}
            </p>
            {usage.free && usage.analyzed >= usage.allowance ? (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900" role="status" data-testid="free-used">
                {FREE_LIMIT_MESSAGE}
              </p>
            ) : null}
          </div>
          <div>
            <p className="text-sm font-medium text-stone-700">Team members</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">
              {seats.members} <span className="text-base font-normal text-stone-500">of {seats.limit}</span>
            </p>
            {seats.pending ? <p className="mt-1 text-xs text-stone-500">{seats.pending} pending invite{seats.pending === 1 ? "" : "s"}</p> : null}
            <ButtonLink href="/team" variant="ghost" size="sm" className="mt-1 -ml-3">
              Manage team
            </ButtonLink>
          </div>
        </div>
        <div className="border-t border-stone-100 p-4 text-sm sm:p-5" data-testid="overage-section">
          {policy === "up_to_cap" ? (
            <>
              <OverageToggle allowed={company.overage_allowed} disabled={!access.writable} label={`Allow extra items past ${plan.itemsPerPeriod.toLocaleString()} this month`} />
              <p className="mt-2 pl-8 text-xs text-stone-500">
                ${OVERAGE.priceUsd} per {OVERAGE.perItems} extra items, up to {SEPARATE_PRICING_ABOVE.toLocaleString()} items a month in total. Off unless an owner turns it on.
              </p>
            </>
          ) : policy === "existing" ? (
            <>
              <OverageToggle allowed={company.overage_allowed} disabled={!access.writable} label="Extra items past your allowance (your existing setting)" />
              <p className="mt-2 pl-8 text-xs text-stone-500">Kept exactly as you set it earlier. If you turn it off, anything over {SEPARATE_PRICING_ABOVE.toLocaleString()} items a month will be priced separately.</p>
            </>
          ) : policy === "contract" ? (
            <p className="text-stone-600">Usage beyond your allowance follows your custom agreement.</p>
          ) : policy === "separate" ? (
            <p className="text-stone-600">
              Anything over {SEPARATE_PRICING_ABOVE.toLocaleString()} items per month will be priced separately.{" "}
              <Link href="/contact" className="font-medium text-brand-700 hover:underline">
                Ask for a custom quote
              </Link>
            </p>
          ) : (
            <p className="text-stone-600">{FREE_OFFER} Everything you&apos;ve made stays available to view, edit, print and export.</p>
          )}
          <p className="mt-3 text-xs text-stone-500">{ITEM_COUNT_NOTE} {usage.free ? "" : "On paid plans, re-analyzing an item counts again. "}Pricing by hand, estimates, selling and settlement are never metered.</p>
        </div>
      </Card>

      <section aria-labelledby="plans-title" id="choose-plan" className="scroll-mt-20">
        <h2 id="plans-title" className="text-lg font-semibold text-stone-900">
          Plans
        </h2>
        <ul className="mt-3 grid gap-4 sm:grid-cols-3">
          {(["professional", "business", "enterprise"] as const).map((id) => {
            const p = PLANS[id];
            const current = company.plan === id && company.subscription_status === "active";
            return (
              <li key={id} className="flex flex-col rounded-xl border border-stone-200 bg-white p-4">
                <p className="font-semibold text-stone-900">{p.name}</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{p.priceMonthly != null ? `$${p.priceMonthly}` : "Custom"}<span className="text-sm font-normal text-stone-500">{p.priceMonthly != null ? " / mo" : ""}</span></p>
                <ul className="mt-3 flex-1 space-y-1 text-sm text-stone-700">
                  {p.features.slice(0, 3).map((f) => (
                    <li key={f} className="flex gap-1.5">
                      <Check className="mt-0.5 size-4 shrink-0 text-brand-600" aria-hidden /> {f}
                    </li>
                  ))}
                </ul>
                <div className="mt-4">
                  {id === "enterprise" ? (
                    <ButtonLink href="/contact" variant="secondary" className="w-full">
                      Talk to us
                    </ButtonLink>
                  ) : (
                    <ChoosePlanButton plan={id} label={company.plan === "trial" || company.subscription_status !== "active" ? `Choose ${p.name}` : `Switch to ${p.name}`} current={current} />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {!stripeOn ? <p className="mt-2 text-xs text-stone-500">{isDemoMode() ? "Stripe isn't configured, so choosing a plan is simulated in local mode." : "Payments aren't configured on this server yet."}</p> : <p className="mt-2 text-xs text-stone-500">Payments are handled by Stripe. Plan changes after checkout are made in the billing portal.</p>}
      </section>

      {isDemoMode() && !stripeOn ? <BillingSimulator /> : null}
    </div>
  );
}
