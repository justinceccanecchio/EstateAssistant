import Link from "next/link";
import { Check } from "lucide-react";
import { OVERAGE, PLANS, PUBLIC_PLANS, SEPARATE_PRICING_ABOVE, TRIAL_DAYS } from "@/config/plans";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/lib/cn";

export const metadata = { title: "Pricing" };

export default function PricingPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight text-stone-900 sm:text-4xl">Pricing for estate sale companies</h1>
      <p className="mt-3 max-w-2xl text-lg text-stone-600">
        Every plan starts with a {TRIAL_DAYS}-day free trial ({PLANS.trial.itemsPerPeriod} AI-analyzed items, no card). Manual pricing, estimates, selling and settlement are never metered—an item counts toward your allowance each time the AI reads its photos (re-analyzing counts again).
      </p>
      <ul className="mt-10 grid gap-5 lg:grid-cols-3" data-testid="plans">
        {PUBLIC_PLANS.map((id) => {
          const plan = PLANS[id];
          const featured = id === "business";
          return (
            <li key={id} className={cn("flex flex-col rounded-2xl border bg-white p-6", featured ? "border-brand-500 ring-2 ring-brand-100" : "border-stone-200")}>
              <h2 className="text-lg font-semibold text-stone-900">{plan.name}</h2>
              <p className="mt-1 text-sm text-stone-600">{plan.blurb}</p>
              <p className="mt-5">
                {plan.priceMonthly != null ? (
                  <>
                    <span className="text-4xl font-semibold tabular-nums text-stone-900">${plan.priceMonthly}</span>
                    <span className="text-stone-500"> / month</span>
                  </>
                ) : (
                  <span className="text-2xl font-semibold text-stone-900">Custom</span>
                )}
              </p>
              <ul className="mt-5 flex-1 space-y-2 text-sm text-stone-700">
                {plan.features.map((f) => (
                  <li key={f} className="flex gap-2">
                    <Check className="mt-0.5 size-4 shrink-0 text-brand-600" aria-hidden />
                    {f}
                  </li>
                ))}
              </ul>
              <ButtonLink href={plan.priceMonthly != null ? "/signup" : "/contact"} variant={featured ? "primary" : "secondary"} className="mt-6">
                {plan.priceMonthly != null ? "Start free trial" : "Talk to us"}
              </ButtonLink>
            </li>
          );
        })}
      </ul>
      <p className="mt-6 text-stone-700" data-testid="pricing-statement">
        Anything over 2,000 items per month will be priced separately.{" "}
        <Link href="/contact" className="text-sm font-medium text-brand-700 hover:underline">
          Ask for a custom quote
        </Link>
      </p>
      <div className="mt-10 grid gap-6 text-sm text-stone-600 sm:grid-cols-2">
        <div>
          <h2 className="font-semibold text-stone-900">What if we go over?</h2>
          <p className="mt-1">
            You&apos;ll see usage as you go. Once the monthly allowance is used, new AI analysis pauses; everything else keeps working. On Professional, an owner can allow extra items at ${OVERAGE.priceUsd} per {OVERAGE.perItems}, up to {SEPARATE_PRICING_ABOVE.toLocaleString()} a month in total. Anything over {SEPARATE_PRICING_ABOVE.toLocaleString()} items per month is priced separately—we&apos;ll agree it with you first, never charge it automatically.
          </p>
        </div>
        <div>
          <h2 className="font-semibold text-stone-900">What if we cancel?</h2>
          <p className="mt-1">Your data stays readable and exportable (CSV and PDF). You just can&apos;t add or change things until you resubscribe.</p>
        </div>
      </div>
    </div>
  );
}
