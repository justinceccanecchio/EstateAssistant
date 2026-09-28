"use client";

import { useState } from "react";
import { ExternalLink, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, MoneyInput, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { formatDate, formatMoney, hostnameOf } from "@/lib/format";
import { MANUAL_SOURCES } from "@/lib/comps/providers/manual";
import type { Comparable, PriceType } from "@/lib/types";

export function PriceTypeBadge({ type }: { type: PriceType }) {
  if (type === "sold") return <Badge tone="green">Sold</Badge>;
  if (type === "asking") return <Badge tone="blue">Asking</Badge>;
  return <Badge tone="amber">Price type unknown</Badge>;
}

const SOURCE_LABEL: Record<Comparable["source_type"], string> = {
  manual: "Added by you",
  ebay: "eBay Browse API",
  web_search: "Web search lead",
  demo_fixture: "Demo data",
};

export function ComparableCard({ comp, itemId, onChange, onDelete, disabled }: { comp: Comparable; itemId: string; onChange: (c: Comparable) => void; onDelete: (id: string) => void; disabled?: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [classifying, setClassifying] = useState(false);
  const [leadType, setLeadType] = useState<PriceType>("asking");
  const [leadPrice, setLeadPrice] = useState(comp.price != null ? String(comp.price) : "");

  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await api<{ comparable: Comparable }>(`/api/items/${itemId}/comparables/${comp.id}`, { method: "PATCH", json: body });
      onChange(res.comparable);
      return true;
    } catch (e) {
      toast((e as Error).message, "error");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const needsClassification = comp.price_type === "unknown" || comp.price == null;
  const host = hostnameOf(comp.url);

  return (
    <li className={cn("rounded-lg border bg-white p-3", comp.included ? "border-stone-200" : "border-dashed border-stone-300 bg-stone-50/60")}>
      <div className="flex gap-3">
        {comp.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={comp.image_url} alt="" className="size-14 shrink-0 rounded-md object-cover" loading="lazy" referrerPolicy="no-referrer" />
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <PriceTypeBadge type={comp.price_type} />
            <span className="text-base font-semibold tabular-nums text-stone-900">{comp.price != null ? formatMoney(comp.price, { cents: !Number.isInteger(comp.price) }) : "No price"}</span>
            {comp.shipping != null ? <span className="text-xs text-stone-500">+ {formatMoney(comp.shipping)} shipping</span> : null}
            {comp.buyer_premium != null ? <span className="text-xs text-stone-500">+ {formatMoney(comp.buyer_premium)} premium</span> : null}
          </div>
          <p className="mt-1 line-clamp-2 text-sm text-stone-800">{comp.title}</p>
          <p className="mt-1 text-xs text-stone-500">
            {[comp.source_name, comp.condition, comp.location, comp.sale_date ? formatDate(comp.sale_date) : null].filter(Boolean).join(" · ")}
          </p>
          <p className="mt-0.5 text-[11px] text-stone-400">{SOURCE_LABEL[comp.source_type]}</p>
          {comp.notes && comp.source_type === "manual" ? <p className="mt-1 text-xs text-stone-600">{comp.notes}</p> : null}
        </div>
      </div>

      {needsClassification && !comp.included ? (
        classifying ? (
          <div className="mt-3 flex flex-wrap items-end gap-2 rounded-md bg-amber-50 p-2">
            <div className="w-28">
              <label className="mb-1 block text-xs font-medium text-stone-700" htmlFor={`lt-${comp.id}`}>
                Price type
              </label>
              <Select id={`lt-${comp.id}`} value={leadType} onChange={(e) => setLeadType(e.target.value as PriceType)} className="h-9 text-sm">
                <option value="asking">Asking</option>
                <option value="sold">Sold</option>
              </Select>
            </div>
            <div className="w-28">
              <label className="mb-1 block text-xs font-medium text-stone-700" htmlFor={`lp-${comp.id}`}>
                Price
              </label>
              <MoneyInput id={`lp-${comp.id}`} value={leadPrice} onChange={(e) => setLeadPrice(e.target.value)} className="h-9 text-sm" />
            </div>
            <Button
              size="sm"
              loading={busy}
              disabled={!leadPrice}
              onClick={async () => {
                if (await patch({ price_type: leadType, price: Number(leadPrice), verified: true, included: true })) setClassifying(false);
              }}
            >
              Confirm &amp; use
            </Button>
          </div>
        ) : (
          <p className="mt-2 text-xs text-amber-800">
            Unverified lead — open the listing, confirm the price, then{" "}
            <button type="button" className="font-semibold underline" onClick={() => setClassifying(true)} disabled={disabled}>
              mark it asking or sold
            </button>
            .
          </p>
        )
      ) : null}

      <div className="mt-2 flex items-center justify-between gap-2">
        <label className={cn("flex items-center gap-2 text-sm", needsClassification && !comp.included ? "text-stone-400" : "text-stone-700")}>
          <input
            type="checkbox"
            className="size-4 accent-brand-600"
            checked={comp.included}
            disabled={disabled || busy || (needsClassification && !comp.included)}
            onChange={(e) => patch({ included: e.target.checked })}
          />
          Use for pricing
        </label>
        <div className="flex items-center gap-1">
          {comp.url ? (
            <a href={comp.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-brand-700 hover:bg-brand-50">
              Open source{host ? ` (${host})` : ""} <ExternalLink className="size-3.5" aria-hidden />
            </a>
          ) : null}
          {comp.source_type !== "demo_fixture" ? (
            <button
              type="button"
              className="grid size-8 place-items-center rounded-md text-stone-400 hover:bg-red-50 hover:text-red-700"
              aria-label="Remove comparable"
              disabled={disabled}
              onClick={async () => {
                try {
                  await api(`/api/items/${itemId}/comparables/${comp.id}`, { method: "DELETE" });
                  onDelete(comp.id);
                } catch (e) {
                  toast((e as Error).message, "error");
                }
              }}
            >
              <Trash2 className="size-4" aria-hidden />
            </button>
          ) : null}
        </div>
      </div>
    </li>
  );
}

const emptyForm = { source_name: "eBay", custom_source: "", title: "", url: "", price_type: "sold" as PriceType, price: "", shipping: "", sale_date: "", location: "", condition: "", notes: "" };

export function AddComparableForm({ itemId, defaultTitle, onAdded, onCancel }: { itemId: string; defaultTitle: string; onAdded: (c: Comparable) => void; onCancel: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ ...emptyForm, title: defaultTitle });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((v) => ({ ...v, [k]: e.target.value }));

  return (
    <form
      className="space-y-3 rounded-lg border border-brand-200 bg-brand-50/40 p-3"
      aria-label="Add comparable"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!f.price) return setError("Enter the price");
        setSaving(true);
        setError(null);
        try {
          const res = await api<{ comparable: Comparable }>(`/api/items/${itemId}/comparables`, {
            method: "POST",
            json: {
              source_name: f.source_name === "Other" ? f.custom_source || "Other" : f.source_name,
              title: f.title,
              url: f.url || null,
              price_type: f.price_type,
              price: Number(f.price),
              shipping: f.shipping || null,
              sale_date: f.sale_date || null,
              location: f.location || null,
              condition: f.condition || null,
              notes: f.notes || null,
            },
          });
          onAdded(res.comparable);
          toast("Comparable added");
          setF({ ...emptyForm, source_name: f.source_name, title: defaultTitle });
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setSaving(false);
        }
      }}
    >
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-stone-700">Price is…</legend>
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-stone-100 p-1" role="radiogroup">
          {(["sold", "asking"] as const).map((t) => (
            <label key={t} className={cn("flex h-10 cursor-pointer items-center justify-center rounded-md text-sm font-medium", f.price_type === t ? "bg-white shadow-sm" : "text-stone-600")}>
              <input type="radio" name="price_type" value={t} checked={f.price_type === t} onChange={() => setF((v) => ({ ...v, price_type: t }))} className="sr-only" />
              {t === "sold" ? "Sold (completed sale)" : "Asking (listing price)"}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Price" htmlFor="c-price" error={error && !f.price ? error : null}>
          <MoneyInput id="c-price" value={f.price} onChange={set("price")} required />
        </Field>
        <Field label="Source" htmlFor="c-source">
          <Select id="c-source" value={f.source_name} onChange={set("source_name")}>
            {MANUAL_SOURCES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {f.source_name === "Other" ? (
        <Field label="Source name" htmlFor="c-custom">
          <Input id="c-custom" value={f.custom_source} onChange={set("custom_source")} />
        </Field>
      ) : null}
      <Field label="Listing title" htmlFor="c-title">
        <Input id="c-title" value={f.title} onChange={set("title")} required maxLength={300} />
      </Field>
      <Field label="Link" htmlFor="c-url" hint="Paste the listing URL (optional).">
        <Input id="c-url" type="url" inputMode="url" value={f.url} onChange={set("url")} placeholder="https://" />
      </Field>
      <details className="group">
        <summary className="cursor-pointer text-sm font-medium text-brand-700">More details (optional)</summary>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Field label="Shipping" htmlFor="c-ship">
            <MoneyInput id="c-ship" value={f.shipping} onChange={set("shipping")} />
          </Field>
          <Field label="Date" htmlFor="c-date">
            <Input id="c-date" type="date" value={f.sale_date} onChange={set("sale_date")} />
          </Field>
          <Field label="Location" htmlFor="c-loc">
            <Input id="c-loc" value={f.location} onChange={set("location")} />
          </Field>
          <Field label="Condition" htmlFor="c-cond">
            <Input id="c-cond" value={f.condition} onChange={set("condition")} placeholder="e.g. Used, good" />
          </Field>
          <Field label="Notes" htmlFor="c-notes" className="col-span-2">
            <Textarea id="c-notes" value={f.notes} onChange={set("notes")} rows={2} placeholder="e.g. Includes original box" />
          </Field>
        </div>
      </details>
      {error && f.price ? (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" loading={saving} icon={<Plus className="size-4" aria-hidden />}>
          Add comparable
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Done
        </Button>
      </div>
    </form>
  );
}
