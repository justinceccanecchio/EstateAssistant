"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";
import type { EstimateAssumptions, Fee, RoughEntry } from "@/lib/types";

const pct = (n: number) => Math.round(n * 1000) / 10;

export function AssumptionsEditor({
  saleId,
  assumptions,
  commissionPct,
  fees,
  history,
  hasSaleOverrides,
}: {
  saleId: string;
  assumptions: EstimateAssumptions;
  commissionPct: number;
  fees: Fee[];
  history: { assumptions: Partial<EstimateAssumptions>; soldCount: number } | null;
  hasSaleOverrides: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [st, setSt] = useState(String(pct(assumptions.sell_through.default ?? 0.7)));
  const [band, setBand] = useState(String(pct(assumptions.sell_through_band)));
  const [discounts, setDiscounts] = useState(assumptions.day_discounts.map((d) => String(pct(d))));
  const [shares, setShares] = useState(assumptions.day_shares.map((d) => String(pct(d))));
  const [commission, setCommission] = useState(String(commissionPct));
  const [feeRows, setFeeRows] = useState<Fee[]>(fees);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(body: Record<string, unknown>, msg = "Estimate updated") {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/sales/${saleId}`, { method: "PATCH", json: body });
      toast(msg);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  }

  const num = (s: string) => Number(s) / 100;
  return (
    <Card>
      <CardHeader title="Assumptions" description="These drive the range. Change them per sale; company defaults live in Settings." />
      <form
        className="space-y-4 p-4 sm:p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void save({
            assumptions: {
              sell_through: { ...assumptions.sell_through, default: num(st) },
              sell_through_band: num(band),
              day_discounts: discounts.map(num),
              day_shares: shares.map(num),
            },
            commission_pct: Number(commission),
            fees: feeRows.filter((f) => f.label.trim()),
          });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Sell-through (other categories)" htmlFor="st" hint="Share of items expected to sell">
            <Input id="st" inputMode="decimal" value={st} onChange={(e) => setSt(e.target.value)} />
          </Field>
          <Field label="Range ± (points)" htmlFor="band" hint="How far sell-through may swing">
            <Input id="band" inputMode="decimal" value={band} onChange={(e) => setBand(e.target.value)} />
          </Field>
          <Field label="Commission %" htmlFor="commission">
            <Input id="commission" inputMode="decimal" value={commission} onChange={(e) => setCommission(e.target.value)} />
          </Field>
        </div>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-stone-700">Sale days (% of sold items · discount %)</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {discounts.map((d, i) => (
              <div key={i} className="flex items-center gap-2 rounded-lg border border-stone-200 p-2 text-sm">
                <span className="w-12 font-medium">Day {i + 1}</span>
                <Input aria-label={`Day ${i + 1} share of sales`} inputMode="decimal" className="h-9" value={shares[i]} onChange={(e) => setShares((s) => s.map((x, j) => (j === i ? e.target.value : x)))} />
                <Input aria-label={`Day ${i + 1} discount`} inputMode="decimal" className="h-9" value={d} onChange={(e) => setDiscounts((s) => s.map((x, j) => (j === i ? e.target.value : x)))} />
              </div>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-stone-700">Fees charged to the client</legend>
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
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={busy}>
            Update estimate
          </Button>
          {history ? (
            <Button variant="secondary" disabled={busy} onClick={() => save({ assumptions: { ...history.assumptions } }, "Using your sale history")}>
              Use our past sales ({history.soldCount} sold items)
            </Button>
          ) : null}
          {hasSaleOverrides ? (
            <Button variant="ghost" disabled={busy} onClick={() => save({ assumptions: null, commission_pct: null, fees: [] }, "Back to company defaults")}>
              Reset to company defaults
            </Button>
          ) : null}
        </div>
      </form>
    </Card>
  );
}

export function RoughEntries({ saleId, entries }: { saleId: string; entries: RoughEntry[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Card>
      <CardHeader title="Walkthrough guesses" description="For rooms you haven't itemized yet: a count and a per-item range. They widen the estimate range." />
      <ul className="divide-y divide-stone-100">
        {entries.map((e) => (
          <li key={e.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm sm:px-5">
            <span className="min-w-0">
              <span className="font-medium">{e.description}</span>
              <span className="text-stone-500">
                {" "}
                · about {e.count.toLocaleString()} × ${e.low_each}–${e.high_each}
                {e.room ? ` · ${e.room}` : ""}
              </span>
            </span>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Remove ${e.description}`}
              onClick={async () => {
                await api(`/api/sales/${saleId}/rough/${e.id}`, { method: "DELETE" });
                router.refresh();
              }}
            >
              <Trash2 className="size-4" aria-hidden />
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="grid gap-2 border-t border-stone-100 p-4 sm:grid-cols-[1fr_6rem_6rem_6rem_7rem_auto] sm:items-end sm:p-5"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const d = Object.fromEntries(new FormData(form).entries()) as Record<string, string>;
          setBusy(true);
          setError(null);
          try {
            await api(`/api/sales/${saleId}/rough`, { method: "POST", json: { description: d.description, room: d.room || null, count: Number(d.count), low_each: Number(d.low_each), high_each: Number(d.high_each) } });
            form.reset();
            router.refresh();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Couldn't add.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="What" htmlFor="rough-desc">
          <Input id="rough-desc" name="description" placeholder="Books in the den" required />
        </Field>
        <Field label="About how many" htmlFor="rough-count">
          <Input id="rough-count" name="count" inputMode="numeric" required />
        </Field>
        <Field label="Low $ each" htmlFor="rough-low">
          <Input id="rough-low" name="low_each" inputMode="decimal" required />
        </Field>
        <Field label="High $ each" htmlFor="rough-high">
          <Input id="rough-high" name="high_each" inputMode="decimal" required />
        </Field>
        <Field label="Room" htmlFor="rough-room">
          <Input id="rough-room" name="room" />
        </Field>
        <Button type="submit" loading={busy}>
          Add
        </Button>
        {error ? (
          <p role="alert" className="text-sm text-red-700 sm:col-span-6">
            {error}
          </p>
        ) : null}
      </form>
    </Card>
  );
}
