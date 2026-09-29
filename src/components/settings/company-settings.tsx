"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";
import type { EstimateAssumptions, Fee } from "@/lib/types";

const pct = (n: number) => String(Math.round(n * 1000) / 10);

export function CompanySettings({
  name,
  commissionPct,
  fees,
  assumptions,
  reportIntro,
  reportMethodology,
}: {
  name: string;
  commissionPct: number;
  fees: Fee[];
  assumptions: EstimateAssumptions;
  reportIntro: string;
  reportMethodology: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [company, setCompany] = useState(name);
  const [commission, setCommission] = useState(String(commissionPct));
  const [feeRows, setFeeRows] = useState(fees);
  const [st, setSt] = useState<Record<string, string>>(Object.fromEntries(Object.entries(assumptions.sell_through).map(([k, v]) => [k, pct(v)])));
  const [discounts, setDiscounts] = useState(assumptions.day_discounts.map(pct));
  const [intro, setIntro] = useState(reportIntro);
  const [method, setMethod] = useState(reportMethodology);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <Card>
      <CardHeader title="Company" description="Your name on reports, and the defaults every new estimate starts from." />
      <form
        className="space-y-5 p-4 sm:p-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await api("/api/company", {
              method: "PATCH",
              json: {
                name: company,
                commission_pct: Number(commission),
                default_fees: feeRows.filter((f) => f.label.trim()),
                assumptions: {
                  sell_through: Object.fromEntries(Object.entries(st).map(([k, v]) => [k, Math.min(1, Math.max(0, Number(v) / 100))])),
                  day_discounts: discounts.map((d) => Math.min(1, Math.max(0, Number(d) / 100))),
                  day_shares: assumptions.day_shares,
                },
                report_intro: intro,
                report_methodology: method,
              },
            });
            toast("Company settings saved");
            router.refresh();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Couldn't save.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Company name" htmlFor="co-name">
            <Input id="co-name" value={company} onChange={(e) => setCompany(e.target.value)} />
          </Field>
          <Field label="Default commission %" htmlFor="co-commission">
            <Input id="co-commission" inputMode="decimal" value={commission} onChange={(e) => setCommission(e.target.value)} />
          </Field>
        </div>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-stone-700">Default fees</legend>
          <div className="space-y-2">
            {feeRows.map((f, i) => (
              <div key={i} className="flex gap-2">
                <Input aria-label="Fee name" className="h-9" value={f.label} onChange={(e) => setFeeRows((r) => r.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                <Input aria-label="Fee amount" inputMode="decimal" className="h-9 w-28!" value={String(f.amount)} onChange={(e) => setFeeRows((r) => r.map((x, j) => (j === i ? { ...x, amount: Number(e.target.value) || 0 } : x)))} />
                <Button size="sm" variant="ghost" aria-label="Remove fee" onClick={() => setFeeRows((r) => r.filter((_, j) => j !== i))}>
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </div>
            ))}
            <Button size="sm" variant="ghost" icon={<Plus className="size-4" aria-hidden />} onClick={() => setFeeRows((r) => [...r, { label: "", amount: 0 }])}>
              Add fee
            </Button>
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-stone-700">Sell-through by category (% of items that usually sell)</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {Object.keys(st).map((k) => (
              <label key={k} className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 px-2.5 py-1.5 text-sm">
                <span className="truncate">{k === "default" ? "Everything else" : k}</span>
                <Input aria-label={`Sell-through for ${k}`} inputMode="decimal" className="h-8 w-16! text-sm" value={st[k]} onChange={(e) => setSt((x) => ({ ...x, [k]: e.target.value }))} />
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-stone-700">Usual discount by sale day (%)</legend>
          <div className="flex flex-wrap gap-2">
            {discounts.map((d, i) => (
              <label key={i} className="flex items-center gap-2 text-sm">
                Day {i + 1}
                <Input aria-label={`Day ${i + 1} discount`} inputMode="decimal" className="h-9 w-20!" value={d} onChange={(e) => setDiscounts((x) => x.map((y, j) => (j === i ? e.target.value : y)))} />
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Client report introduction" htmlFor="co-intro" hint="Appears at the top of client estimates.">
          <Textarea id="co-intro" value={intro} onChange={(e) => setIntro(e.target.value)} rows={3} maxLength={3000} />
        </Field>
        <Field label="How we estimate (optional)" htmlFor="co-method" hint="Leave blank to use the standard plain-language explanation.">
          <Textarea id="co-method" value={method} onChange={(e) => setMethod(e.target.value)} rows={3} maxLength={3000} />
        </Field>
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
        <Button type="submit" loading={busy}>
          Save company settings
        </Button>
      </form>
    </Card>
  );
}
