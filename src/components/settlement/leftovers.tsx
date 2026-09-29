"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input, MoneyInput, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";
import { formatMoney } from "@/lib/format";

type Disposition = "bulk_sale" | "buyout" | "donation" | "consignment";
const LABELS: Record<Disposition, string> = { bulk_sale: "Bulk lot sale", buyout: "Buyout", donation: "Donation", consignment: "Consignment" };

export interface LotView {
  id: string;
  name: string;
  disposition: Disposition;
  itemCount: number;
  tagValue: number;
  buyer: string | null;
  amount: number | null;
  status: "open" | "closed";
}

export function Leftovers({ saleId, lots, unsoldCount, unsoldTagValue, canEdit }: { saleId: string; lots: LotView[]; unsoldCount: number; unsoldTagValue: number; canEdit: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(key: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(key);
    setError(null);
    try {
      await fn();
      toast(ok);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader title="Leftovers" description={`${unsoldCount.toLocaleString()} unsold item${unsoldCount === 1 ? "" : "s"} not in a lot (tag value ${formatMoney(unsoldTagValue)})`} />
      {error ? (
        <p role="alert" className="mx-4 mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 sm:mx-5">
          {error}
        </p>
      ) : null}
      {lots.length ? (
        <ul className="divide-y divide-stone-100" data-testid="lots">
          {lots.map((l) => (
            <li key={l.id} className="space-y-2 px-4 py-3 sm:px-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium text-stone-900">
                  {LABELS[l.disposition]}: {l.name} <span className="text-sm font-normal text-stone-500">· {l.itemCount} items · tag value {formatMoney(l.tagValue)}{l.buyer ? ` · ${l.buyer}` : ""}</span>
                </p>
                <span className="text-sm">{l.status === "closed" ? `Closed${l.amount != null ? ` · ${formatMoney(l.amount)}` : ""}` : "Open"}</span>
              </div>
              {canEdit && l.status === "open" ? (
                <form
                  className="flex flex-wrap items-end gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const d = Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string, string>;
                    void run(l.id, () => api(`/api/sales/${saleId}/lots/${l.id}`, { method: "PATCH", json: { close: true, amount: d.amount ? Number(d.amount) : null, buyer: d.buyer || l.buyer } }), "Lot closed");
                  }}
                >
                  {l.disposition === "bulk_sale" || l.disposition === "buyout" ? (
                    <div className="w-32">
                      <MoneyInput name="amount" aria-label="Amount received" placeholder="Amount" required />
                    </div>
                  ) : null}
                  <Input name="buyer" aria-label="Buyer or recipient" placeholder={l.disposition === "donation" ? "Charity" : "Buyer"} defaultValue={l.buyer ?? ""} className="w-48!" />
                  <Button type="submit" size="sm" loading={busy === l.id}>
                    Close lot
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => run(`d-${l.id}`, () => api(`/api/sales/${saleId}/lots/${l.id}`, { method: "PATCH", json: { dissolve: true } }), "Items are available again")}>
                    Undo lot
                  </Button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {canEdit && unsoldCount ? (
        <form
          className="grid gap-3 border-t border-stone-100 p-4 sm:grid-cols-[1fr_12rem_auto] sm:items-end sm:p-5"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const d = Object.fromEntries(new FormData(form).entries()) as Record<string, string>;
            void run("new", () => api(`/api/sales/${saleId}/lots`, { method: "POST", json: { name: d.name, disposition: d.disposition, all_unsold: true } }), "Leftovers grouped");
          }}
        >
          <Field label="Group all unsold items as" htmlFor="lot-name">
            <Input id="lot-name" name="name" defaultValue="Leftovers" required />
          </Field>
          <Field label="What happens to them" htmlFor="lot-disposition">
            <Select id="lot-disposition" name="disposition" defaultValue="buyout">
              {(Object.keys(LABELS) as Disposition[]).map((d) => (
                <option key={d} value={d}>
                  {LABELS[d]}
                </option>
              ))}
            </Select>
          </Field>
          <Button type="submit" loading={busy === "new"}>
            Create lot
          </Button>
        </form>
      ) : null}
    </Card>
  );
}
