"use client";

import { useMemo, useState } from "react";
import { OVERAGE, PLANS } from "@/config/plans";

type PaidPlan = "professional" | "business";

/** Cheapest plan that fits the team and volume, with overage priced in. */
export function recommend(itemsPerMonth: number, team: number) {
  const options = (["professional", "business"] as PaidPlan[])
    .filter((id) => PLANS[id].seats >= team)
    .map((id) => {
      const plan = PLANS[id];
      const over = Math.max(0, itemsPerMonth - plan.itemsPerPeriod);
      const overageCost = Math.ceil(over / OVERAGE.perItems) * OVERAGE.priceUsd;
      return { id, plan, over, overageCost, total: (plan.priceMonthly ?? 0) + overageCost };
    })
    .sort((a, b) => a.total - b.total);
  // Very large teams or volumes are cheaper on a custom plan.
  if (!options.length || options[0].total > 600) return null;
  return options[0];
}

export function CostCalculator() {
  const [sales, setSales] = useState(3);
  const [itemsPerSale, setItemsPerSale] = useState(400);
  const [team, setTeam] = useState(4);
  const [analyzedShare, setAnalyzedShare] = useState(70);

  const itemsPerMonth = Math.round((sales * itemsPerSale * analyzedShare) / 100);
  const rec = useMemo(() => recommend(itemsPerMonth, team), [itemsPerMonth, team]);

  return (
    <div className="grid gap-6 rounded-2xl border border-stone-200 bg-white p-5 sm:p-8 lg:grid-cols-[1fr_22rem]" data-testid="cost-calculator">
      <div className="space-y-6">
        <Slider id="calc-sales" label="Sales per month" value={sales} min={1} max={20} onChange={setSales} format={(v) => String(v)} />
        <Slider id="calc-items" label="Items per sale" value={itemsPerSale} min={50} max={3000} step={50} onChange={setItemsPerSale} format={(v) => v.toLocaleString()} />
        <Slider
          id="calc-share"
          label="Items you'll have AI analyze"
          hint="Box lots and obvious items can be priced by hand—those are free."
          value={analyzedShare}
          min={10}
          max={100}
          step={5}
          onChange={setAnalyzedShare}
          format={(v) => `${v}%`}
        />
        <Slider id="calc-team" label="People on your team" value={team} min={1} max={25} onChange={setTeam} format={(v) => String(v)} />
      </div>
      <div className="flex flex-col justify-between rounded-xl bg-brand-50 p-5" aria-live="polite">
        {rec ? (
          <div>
            <p className="text-sm font-medium text-brand-800">Best fit</p>
            <p className="mt-1 text-2xl font-semibold text-stone-900" data-testid="calc-plan">
              {rec.plan.name}
            </p>
            <p className="mt-3">
              <span className="text-4xl font-semibold tabular-nums text-stone-900" data-testid="calc-total">
                ${rec.total.toLocaleString()}
              </span>
              <span className="text-stone-600"> / month</span>
            </p>
            <dl className="mt-4 space-y-1.5 text-sm text-stone-700">
              <Row label="AI-analyzed items" value={`${itemsPerMonth.toLocaleString()} / month`} />
              <Row label={`Included in ${rec.plan.name}`} value={rec.plan.itemsPerPeriod.toLocaleString()} />
              {rec.over ? <Row label={`Extra ${rec.over.toLocaleString()} items`} value={`$${rec.overageCost}`} /> : null}
              <Row label="Per sale" value={`about $${Math.round(rec.total / sales).toLocaleString()}`} />
              <Row label="Per analyzed item" value={`about ${Math.max(1, Math.round((rec.total / Math.max(1, itemsPerMonth)) * 100))}¢`} />
            </dl>
          </div>
        ) : (
          <div>
            <p className="text-sm font-medium text-brand-800">Best fit</p>
            <p className="mt-1 text-2xl font-semibold text-stone-900" data-testid="calc-plan">
              Enterprise
            </p>
            <p className="mt-3 text-sm text-stone-700">At {itemsPerMonth.toLocaleString()} analyzed items a month{team > PLANS.business.seats ? ` and ${team} people` : ""}, a custom plan will cost less. Talk to us for a quote.</p>
          </div>
        )}
        <p className="mt-5 text-xs text-stone-500">Estimates from the list prices on this page. Your first {PLANS.trial.itemsPerPeriod} items are free during the trial.</p>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt>{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}

function Slider({ id, label, hint, value, min, max, step = 1, onChange, format }: { id: string; label: string; hint?: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format: (v: number) => string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium text-stone-800">
          {label}
        </label>
        <span className="text-lg font-semibold tabular-nums text-stone-900">{format(value)}</span>
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-2 w-full accent-brand-600" />
      {hint ? <p className="mt-1 text-xs text-stone-500">{hint}</p> : null}
    </div>
  );
}
