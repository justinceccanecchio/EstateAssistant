"use client";

import { useState } from "react";
import { ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, MoneyInput, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { MANUAL_SOURCES } from "@/lib/comps/providers/manual";
import { formatDate, formatMoney, hostnameOf } from "@/lib/format";
import { assessComparable, compRef } from "@/lib/pricing/engine";
import type { Comparable, EvidenceSnapshot, PriceType } from "@/lib/types";

export function PriceTypeBadge({ type }: { type: PriceType }) {
  if (type === "sold") return <Badge tone="green">Sold</Badge>;
  if (type === "asking") return <Badge tone="blue">Asking</Badge>;
  return <Badge tone="amber">Price type unknown</Badge>;
}

const SOURCE_LABEL: Record<Comparable["source_type"], string> = {
  manual: "Entered by you",
  ebay: "eBay listing (retrieved)",
  web_search: "Web search lead",
  demo_fixture: "Demo data — not real evidence",
  company_history: "Sold at an earlier sale in this company",
};

/**
 * One comparable. "Use for pricing" (selection) and "used in the latest
 * suggestion" are shown separately: the recommendation may set aside a
 * selected comparable, and says why.
 */
export function ComparableCard({
  comp,
  itemId,
  onChange,
  onDelete,
  locked,
  usage,
}: {
  comp: Comparable;
  itemId: string;
  onChange: (c: Comparable) => void;
  onDelete: (id: string) => void;
  locked?: boolean;
  /** From the latest (current) recommendation; null if it's outdated or none exists. */
  usage: EvidenceSnapshot | null;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [classifying, setClassifying] = useState(false);
  const [leadType, setLeadType] = useState<PriceType | "">("");
  const [leadPrice, setLeadPrice] = useState(comp.price != null ? String(comp.price) : "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const assessment = assessComparable(comp);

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

  if (editing) {
    return (
      <li>
        <ComparableForm
          itemId={itemId}
          existing={comp}
          defaultTitle={comp.title}
          onSaved={(c) => {
            onChange(c);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      </li>
    );
  }

  const needsClassification = comp.price_type === "unknown" || comp.price == null;
  const host = hostnameOf(comp.url);
  const nonUsd = (comp.currency || "USD").toUpperCase() !== "USD";

  return (
    <li className={cn("rounded-lg border bg-white p-3", comp.included ? "border-stone-200" : "border-dashed border-stone-300 bg-stone-50/60")} data-testid="comparable">
      <div className="flex gap-3">
        {comp.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={comp.image_url} alt="" className="size-14 shrink-0 rounded-md object-cover" loading="lazy" referrerPolicy="no-referrer" />
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white" title="Reference used in the rationale">
              {compRef(comp.ref_number)}
            </span>
            <PriceTypeBadge type={comp.price_type} />
            <span className="text-base font-semibold tabular-nums text-stone-900">
              {comp.price == null ? "No price" : nonUsd ? `${comp.price.toLocaleString()} ${comp.currency}` : formatMoney(comp.price, { cents: !Number.isInteger(comp.price) })}
            </span>
            {comp.shipping != null ? <span className="text-xs text-stone-500">+ {formatMoney(comp.shipping)} shipping</span> : null}
            {comp.buyer_premium != null ? <span className="text-xs text-stone-500">+ {formatMoney(comp.buyer_premium)} premium</span> : null}
          </div>
          <p className="mt-1 line-clamp-2 text-sm text-stone-800">{comp.title}</p>
          <p className="mt-1 text-xs text-stone-500">
            {[comp.source_name, comp.condition, comp.location, comp.sale_date ? formatDate(comp.sale_date) : null].filter(Boolean).join(" · ")}
          </p>
          <p className="mt-0.5 text-[11px] text-stone-400">{SOURCE_LABEL[comp.source_type]}</p>
          {comp.notes && comp.source_type === "manual" ? <p className="mt-1 text-xs text-stone-600">{comp.notes}</p> : null}
          {usage ? (
            <p className={cn("mt-1.5 text-xs font-medium", usage.used ? "text-emerald-700" : "text-stone-500")}>
              {usage.used ? "Used in the current suggestion" : `Not used in the current suggestion${usage.excluded_reason ? ` — ${usage.excluded_reason}` : ""}`}
            </p>
          ) : !assessment.usable && assessment.reason && comp.included ? (
            <p className="mt-1.5 text-xs font-medium text-amber-800">{assessment.reason}</p>
          ) : null}
          {nonUsd ? <p className="mt-1.5 text-xs font-medium text-amber-800">{assessment.reason}</p> : null}
        </div>
      </div>

      {needsClassification && !comp.included && !locked ? (
        classifying ? (
          <div className="mt-3 flex flex-wrap items-end gap-2 rounded-md bg-amber-50 p-2">
            <div className="w-32">
              <label className="mb-1 block text-xs font-medium text-stone-700" htmlFor={`lt-${comp.id}`}>
                Price is…
              </label>
              <Select id={`lt-${comp.id}`} value={leadType} onChange={(e) => setLeadType(e.target.value as PriceType)} className="h-10 text-sm">
                <option value="">Choose…</option>
                <option value="asking">Asking</option>
                <option value="sold">Sold</option>
              </Select>
            </div>
            <div className="w-28">
              <label className="mb-1 block text-xs font-medium text-stone-700" htmlFor={`lp-${comp.id}`}>
                Price
              </label>
              <MoneyInput id={`lp-${comp.id}`} value={leadPrice} onChange={(e) => setLeadPrice(e.target.value)} className="h-10 text-sm" />
            </div>
            <Button
              size="sm"
              className="h-10"
              loading={busy}
              disabled={!leadPrice || !leadType}
              onClick={async () => {
                if (await patch({ price_type: leadType, price: Number(leadPrice), verified: true, included: true })) setClassifying(false);
              }}
            >
              Confirm &amp; use
            </Button>
          </div>
        ) : (
          <p className="mt-2 text-xs text-amber-800">
            Unverified — open the listing, check the price, then{" "}
            <button type="button" className="font-semibold underline" onClick={() => setClassifying(true)}>
              mark it asking or sold
            </button>
            .
          </p>
        )
      ) : null}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <label className={cn("flex min-h-10 items-center gap-2 text-sm", (needsClassification && !comp.included) || nonUsd ? "text-stone-400" : "text-stone-700")}>
          <input
            type="checkbox"
            className="size-5 accent-brand-600"
            checked={comp.included}
            disabled={locked || busy || (needsClassification && !comp.included) || nonUsd}
            onChange={(e) => patch({ included: e.target.checked })}
          />
          Use for pricing
        </label>
        <div className="flex items-center gap-1">
          {comp.url ? (
            <a href={comp.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex h-10 items-center gap-1 rounded-md px-2 text-xs font-medium text-brand-700 hover:bg-brand-50">
              Open{host ? ` ${host}` : ""} <ExternalLink className="size-3.5" aria-hidden />
            </a>
          ) : null}
          {comp.source_type === "manual" && !locked ? (
            <button type="button" className="grid size-10 place-items-center rounded-md text-stone-500 hover:bg-stone-100" aria-label={`Edit ${compRef(comp.ref_number)}`} onClick={() => setEditing(true)}>
              <Pencil className="size-4" aria-hidden />
            </button>
          ) : null}
          {comp.source_type !== "demo_fixture" && !locked ? (
            confirmDelete ? (
              <span className="flex items-center gap-1">
                <Button
                  size="sm"
                  variant="danger"
                  onClick={async () => {
                    try {
                      await api(`/api/items/${itemId}/comparables/${comp.id}`, { method: "DELETE" });
                      onDelete(comp.id);
                    } catch (e) {
                      toast((e as Error).message, "error");
                    }
                  }}
                >
                  Remove
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                  Keep
                </Button>
              </span>
            ) : (
              <button type="button" className="grid size-10 place-items-center rounded-md text-stone-400 hover:bg-red-50 hover:text-red-700" aria-label={`Remove ${compRef(comp.ref_number)}`} onClick={() => setConfirmDelete(true)}>
                <Trash2 className="size-4" aria-hidden />
              </button>
            )
          ) : null}
        </div>
      </div>
    </li>
  );
}

type FormState = { source_name: string; custom_source: string; title: string; url: string; price_type: "" | "sold" | "asking"; price: string; shipping: string; sale_date: string; location: string; condition: string; notes: string };

function initialForm(existing: Comparable | undefined, defaultTitle: string): FormState {
  const known = existing && (MANUAL_SOURCES as readonly string[]).includes(existing.source_name);
  return {
    source_name: existing ? (known ? existing.source_name : "Other") : "eBay",
    custom_source: existing && !known ? existing.source_name : "",
    title: existing?.title ?? defaultTitle,
    url: existing?.url ?? "",
    price_type: existing && existing.price_type !== "unknown" ? existing.price_type : "",
    price: existing?.price != null ? String(existing.price) : "",
    shipping: existing?.shipping != null ? String(existing.shipping) : "",
    sale_date: existing?.sale_date ?? "",
    location: existing?.location ?? "",
    condition: existing?.condition ?? "",
    notes: existing?.notes ?? "",
  };
}

/** Compact form for adding (or correcting) a comparable you found yourself. */
export function ComparableForm({ itemId, defaultTitle, existing, onSaved, onCancel }: { itemId: string; defaultTitle: string; existing?: Comparable; onSaved: (c: Comparable) => void; onCancel: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<FormState>(() => initialForm(existing, defaultTitle));
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState | "form", string>>>({});
  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setF((v) => ({ ...v, [k]: e.target.value }));
    setErrors((x) => ({ ...x, [k]: undefined, form: undefined }));
  };
  const idp = existing ? `ce-${existing.id.slice(0, 6)}` : "c";

  return (
    <form
      className="space-y-3 rounded-lg border border-brand-200 bg-brand-50/40 p-3"
      aria-label={existing ? `Edit comparable ${compRef(existing.ref_number)}` : "Add comparable"}
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const errs: typeof errors = {};
        if (!f.price_type) errs.price_type = "Choose Sold or Asking.";
        if (!f.price || !(Number(f.price) >= 0)) errs.price = "Enter the price in US dollars.";
        if (!f.title.trim()) errs.title = "Add a short listing title.";
        if (Object.keys(errs).length) return setErrors(errs);
        setSaving(true);
        const body = {
          source_name: f.source_name === "Other" ? f.custom_source.trim() || "Other" : f.source_name,
          title: f.title,
          url: f.url || null,
          price_type: f.price_type,
          price: Number(f.price),
          shipping: f.shipping || null,
          sale_date: f.sale_date || null,
          location: f.location || null,
          condition: f.condition || null,
          notes: f.notes || null,
        };
        try {
          const res = existing
            ? await api<{ comparable: Comparable }>(`/api/items/${itemId}/comparables/${existing.id}`, { method: "PATCH", json: body })
            : await api<{ comparable: Comparable }>(`/api/items/${itemId}/comparables`, { method: "POST", json: body });
          onSaved(res.comparable);
          toast(existing ? "Comparable updated" : `Comparable ${compRef(res.comparable.ref_number)} added`);
          if (!existing) setF({ ...initialForm(undefined, defaultTitle), source_name: f.source_name, custom_source: f.custom_source });
        } catch (err) {
          setErrors({ form: (err as Error).message });
        } finally {
          setSaving(false);
        }
      }}
    >
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-stone-700">This price is…</legend>
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-stone-100 p-1" role="radiogroup" aria-describedby={errors.price_type ? `${idp}-type-err` : undefined}>
          {(["sold", "asking"] as const).map((t) => (
            <label key={t} className={cn("flex min-h-11 cursor-pointer items-center justify-center rounded-md px-2 text-center text-sm font-medium", f.price_type === t ? "bg-white shadow-sm ring-1 ring-brand-500" : "text-stone-600")}>
              <input
                type="radio"
                name={`${idp}-price_type`}
                value={t}
                checked={f.price_type === t}
                onChange={() => {
                  setF((v) => ({ ...v, price_type: t }));
                  setErrors((x) => ({ ...x, price_type: undefined }));
                }}
                className="sr-only"
              />
              {t === "sold" ? "Sold — a completed sale" : "Asking — listed, not sold"}
            </label>
          ))}
        </div>
        {errors.price_type ? (
          <p id={`${idp}-type-err`} className="mt-1 text-sm text-red-700" role="alert">
            {errors.price_type}
          </p>
        ) : null}
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Price (USD)" htmlFor={`${idp}-price`} error={errors.price}>
          <MoneyInput id={`${idp}-price`} value={f.price} onChange={set("price")} />
        </Field>
        <Field label="Source" htmlFor={`${idp}-source`}>
          <Select id={`${idp}-source`} value={f.source_name} onChange={set("source_name")}>
            {MANUAL_SOURCES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {f.source_name === "Other" ? (
        <Field label="Source name" htmlFor={`${idp}-custom`}>
          <Input id={`${idp}-custom`} value={f.custom_source} onChange={set("custom_source")} />
        </Field>
      ) : null}
      <Field label="Listing title" htmlFor={`${idp}-title`} error={errors.title}>
        <Input id={`${idp}-title`} value={f.title} onChange={set("title")} maxLength={300} />
      </Field>
      <Field label="Link" htmlFor={`${idp}-url`} hint="Optional — paste the listing URL.">
        <Input id={`${idp}-url`} type="url" inputMode="url" value={f.url} onChange={set("url")} placeholder="https://" />
      </Field>
      <details className="group" open={Boolean(existing && (existing.shipping || existing.sale_date || existing.location || existing.condition || existing.notes))}>
        <summary className="flex min-h-10 cursor-pointer items-center text-sm font-medium text-brand-700">More details (optional)</summary>
        <div className="mt-2 grid grid-cols-2 gap-3">
          <Field label="Shipping" htmlFor={`${idp}-ship`}>
            <MoneyInput id={`${idp}-ship`} value={f.shipping} onChange={set("shipping")} />
          </Field>
          <Field label="Date" htmlFor={`${idp}-date`}>
            <Input id={`${idp}-date`} type="date" value={f.sale_date} onChange={set("sale_date")} />
          </Field>
          <Field label="Location" htmlFor={`${idp}-loc`}>
            <Input id={`${idp}-loc`} value={f.location} onChange={set("location")} />
          </Field>
          <Field label="Condition" htmlFor={`${idp}-cond`}>
            <Input id={`${idp}-cond`} value={f.condition} onChange={set("condition")} placeholder="e.g. Used, good" />
          </Field>
          <Field label="Notes" htmlFor={`${idp}-notes`} className="col-span-2">
            <Textarea id={`${idp}-notes`} value={f.notes} onChange={set("notes")} rows={2} placeholder="e.g. Includes original box" />
          </Field>
        </div>
      </details>
      {errors.form ? (
        <p className="text-sm text-red-700" role="alert">
          {errors.form}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" loading={saving} icon={existing ? undefined : <Plus className="size-4" aria-hidden />}>
          {existing ? "Save comparable" : "Add comparable"}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          {existing ? "Cancel" : "Done"}
        </Button>
      </div>
    </form>
  );
}
