"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock, Search, Undo2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Input, MoneyInput, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { formatMoney, itemNumber } from "@/lib/format";
import type { LiveSummary, SellView } from "@/lib/services/selling";

type Pay = "cash" | "card" | "other";

export function SellConsole({ saleId, initial, canVoid }: { saleId: string; initial: LiveSummary; canVoid: boolean }) {
  const toast = useToast();
  const [summary, setSummary] = useState(initial);
  const [day, setDay] = useState(initial.day);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SellView[]>([]);
  const [active, setActive] = useState<SellView | null>(null);
  const [searching, setSearching] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const days = Math.max(initial.discounts.length, day);

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ summary: LiveSummary }>(`/api/sales/${saleId}/sell`);
      setSummary(r.summary);
    } catch {}
  }, [saleId]);

  // Everyone's sales add up live.
  useEffect(() => {
    const t = setInterval(refresh, 5000);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    if (!q.trim()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear results when the box is emptied
      setResults([]);
      return;
    }
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const r = await api<{ items: SellView[] }>(`/api/sales/${saleId}/sell?q=${encodeURIComponent(q)}`);
        setResults(r.items);
        if (r.items.length === 1 || (r.items[0] && /^#?\d+$/.test(q.trim()) && r.items[0].item_number === Number(q.replace("#", "")))) setActive(r.items[0]);
      } catch {}
      setSearching(false);
    }, 250);
    return () => clearTimeout(t);
  }, [q, saleId]);

  const done = () => {
    setActive(null);
    setQ("");
    setResults([]);
    void refresh();
    input.current?.focus();
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="sell-totals">
        <Total label={`Day ${day} sales`} value={formatMoney(summary.byDay.find((d) => d.day === day)?.total ?? 0)} />
        <Total label="All days" value={formatMoney(summary.gross)} />
        <Total label="Items sold" value={summary.itemsSold.toLocaleString()} />
        <Total label="Still available" value={`${summary.availableItems.toLocaleString()} · ${formatMoney(summary.remainingTagValue)}`} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="sale-day" className="text-sm font-medium text-stone-700">
          Sale day
        </label>
        <Select id="sale-day" value={day} onChange={(e) => setDay(Number(e.target.value))} className="h-10 w-auto!">
          {Array.from({ length: days }, (_, i) => (
            <option key={i} value={i + 1}>
              Day {i + 1}
              {summary.discounts[i] ? ` · ${Math.round(summary.discounts[i] * 100)}% off` : " · full price"}
            </option>
          ))}
        </Select>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-stone-400" aria-hidden />
        <Input
          ref={input}
          autoFocus
          inputMode="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Tag number or search"
          aria-label="Find item by tag number or name"
          className="h-14 pl-11 text-lg"
          data-testid="sell-search"
        />
      </div>

      {active ? (
        <SellPanel key={active.id} item={active} day={day} discount={summary.discounts[day - 1] ?? 0} onClose={() => setActive(null)} onDone={done} toast={toast} />
      ) : results.length ? (
        <ul className="divide-y divide-stone-100 overflow-hidden rounded-xl border border-stone-200 bg-white" aria-label="Matching items">
          {results.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => setActive(r)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left hover:bg-stone-50">
                <span className="font-mono text-sm text-stone-500">#{itemNumber(r.item_number)}</span>
                <span className="min-w-0 flex-1 truncate font-medium">{r.title}</span>
                <SellBadge item={r} />
                <span className="tabular-nums">{r.tag != null ? formatMoney(r.tag) : "—"}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : q && !searching ? (
        <p className="text-center text-sm text-stone-500">No items match “{q}”.</p>
      ) : null}

      <Card>
        <CardHeader title="Recent sales" description="Everyone's sales, newest first" />
        <ul className="divide-y divide-stone-100 text-sm" data-testid="recent-sales-list">
          {summary.recent.length === 0 ? <li className="px-4 py-3 text-stone-500 sm:px-5">No sales yet.</li> : null}
          {summary.recent.map((r) => (
            <li key={r.id} className={cn("flex items-center gap-3 px-4 py-2.5 sm:px-5", r.voided_at && "text-stone-400 line-through")}>
              <span className="font-mono text-stone-500">#{itemNumber(r.item_number)}</span>
              <span className="min-w-0 flex-1 truncate">
                {r.quantity > 1 ? `${r.quantity} × ` : ""}
                {r.title}
                <span className="text-stone-400"> · day {r.sale_day} · {r.payment_method}{r.seller ? ` · ${r.seller}` : ""}</span>
              </span>
              <span className="tabular-nums">{formatMoney(r.sold_price)}</span>
              {canVoid && !r.voided_at ? (
                <button
                  type="button"
                  className="grid size-9 place-items-center rounded-lg text-stone-500 hover:bg-stone-100"
                  aria-label={`Void sale of item ${itemNumber(r.item_number)}`}
                  onClick={async () => {
                    if (!confirm("Void this sale? The item becomes available again.")) return;
                    await api(`/api/item-sales/${r.id}/void`, { method: "POST" });
                    toast("Sale voided");
                    void refresh();
                  }}
                >
                  <Undo2 className="size-4" aria-hidden />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function Total({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-stone-200 bg-white px-3 py-2.5">
      <p className="text-[11px] font-medium uppercase tracking-wide text-stone-500">{label}</p>
      <p className="mt-0.5 text-lg font-semibold tabular-nums text-stone-900">{value}</p>
    </div>
  );
}

function SellBadge({ item }: { item: SellView }) {
  if (item.remaining === 0) return <Badge tone="green">Sold</Badge>;
  if (item.holdActive) return <Badge tone="blue">Held</Badge>;
  if (item.remaining < item.quantity) return <Badge tone="amber">{item.remaining} left</Badge>;
  return null;
}

function SellPanel({ item, day, discount, onClose, onDone, toast }: { item: SellView; day: number; discount: number; onClose: () => void; onDone: () => void; toast: (m: string, t?: "success" | "error" | "info") => void }) {
  const [qty, setQty] = useState(1);
  const [disc, setDisc] = useState(Math.round(discount * 100));
  const [custom, setCustom] = useState("");
  const [pay, setPay] = useState<Pay>("card");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [holdOpen, setHoldOpen] = useState(false);
  const list = item.each != null ? item.each * qty : null;
  const price = custom ? Number(custom) : list != null ? Math.round(list * (1 - disc / 100) * 100) / 100 : null;

  async function sell(override = false) {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/items/${item.id}/sell`, { method: "POST", json: { quantity: qty, discount_pct: disc, sold_price: custom ? Number(custom) : null, payment_method: pay, sale_day: day, override_hold: override } });
      toast(`Sold #${itemNumber(item.item_number)} for ${formatMoney(price)}`);
      onDone();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && item.holdActive && !override && confirm(`${err.message}`)) {
        setBusy(false);
        return sell(true);
      }
      setError(err instanceof Error ? err.message : "Couldn't record the sale.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-4 sm:p-5" data-testid="sell-panel">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-sm text-stone-500">#{itemNumber(item.item_number)}</p>
          <h2 className="text-lg font-semibold text-stone-900">{item.title}</h2>
          <p className="text-sm text-stone-600">
            {item.tag != null ? `Tag ${formatMoney(item.tag)}` : "No approved price"}
            {item.quantity > 1 ? ` · ${item.remaining} of ${item.quantity} left (${formatMoney(item.each)} each)` : ""}
            {item.location ? ` · ${item.location}` : ""}
          </p>
          {item.holdActive ? (
            <p className="mt-1 inline-flex items-center gap-1 text-sm text-sky-800">
              <Clock className="size-4" aria-hidden /> Held for {item.hold!.name} until {new Date(item.hold!.expires_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
            </p>
          ) : null}
        </div>
        <SellBadge item={item} />
      </div>

      {item.remaining > 0 ? (
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {item.quantity > 1 ? (
              <label className="text-sm">
                <span className="mb-1 block font-medium text-stone-700">Quantity</span>
                <Input type="number" min={1} max={item.remaining} value={qty} onChange={(e) => setQty(Math.min(item.remaining, Math.max(1, Number(e.target.value) || 1)))} />
              </label>
            ) : null}
            <label className="text-sm">
              <span className="mb-1 block font-medium text-stone-700">Discount %</span>
              <Input type="number" min={0} max={100} value={disc} onChange={(e) => setDisc(Math.min(100, Math.max(0, Number(e.target.value) || 0)))} disabled={!!custom} />
            </label>
            <label className="text-sm">
              <span className="mb-1 block font-medium text-stone-700">Or price</span>
              <MoneyInput value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={price != null ? String(price) : "0"} aria-label="Sold price" />
            </label>
          </div>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Payment">
            {(["cash", "card", "other"] as Pay[]).map((p) => (
              <button key={p} type="button" role="radio" aria-checked={pay === p} onClick={() => setPay(p)} className={cn("h-12 rounded-lg border text-sm font-medium capitalize", pay === p ? "border-brand-600 bg-brand-600 text-white" : "border-stone-300 bg-white text-stone-700")}>
                {p}
              </button>
            ))}
          </div>
          {error ? (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          ) : null}
          <Button size="lg" className="w-full" loading={busy} disabled={price == null || !Number.isFinite(price)} onClick={() => sell()} icon={<CheckCircle2 className="size-5" aria-hidden />}>
            Mark sold · {formatMoney(price)}
          </Button>
          <div className="flex flex-wrap gap-2">
            {item.holdActive ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={async () => {
                  await api(`/api/items/${item.id}/hold`, { method: "DELETE" });
                  toast("Hold released");
                  onDone();
                }}
              >
                Release hold
              </Button>
            ) : (
              <Button variant="secondary" size="sm" onClick={() => setHoldOpen((o) => !o)}>
                Hold for someone
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
          </div>
          {holdOpen ? (
            <form
              className="grid gap-2 rounded-lg bg-stone-50 p-3 sm:grid-cols-[1fr_10rem_6rem_auto] sm:items-end"
              onSubmit={async (e) => {
                e.preventDefault();
                const d = Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string, string>;
                try {
                  await api(`/api/items/${item.id}/hold`, { method: "POST", json: { name: d.name, phone: d.phone || null, hours: Number(d.hours) || 2 } });
                  toast(`Held for ${d.name}`);
                  onDone();
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Couldn't hold.");
                }
              }}
            >
              <Input name="name" placeholder="Name" aria-label="Hold for (name)" required />
              <Input name="phone" placeholder="Phone (optional)" aria-label="Phone" />
              <Input name="hours" type="number" defaultValue={2} min={0.25} max={72} step={0.25} aria-label="Hours" />
              <Button type="submit" size="sm">
                Hold
              </Button>
            </form>
          ) : null}
        </div>
      ) : (
        <div className="mt-4 flex gap-2">
          <Button variant="secondary" onClick={onClose}>
            Back
          </Button>
        </div>
      )}
    </Card>
  );
}
