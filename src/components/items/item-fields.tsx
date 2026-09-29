"use client";

import { AlertTriangle, Check, ChevronDown, Eye, Lightbulb, PencilLine, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { CONDITION_LABELS, FUNCTIONAL_LABELS } from "@/lib/format";
import { CATEGORIES, CONDITIONS, FUNCTIONAL_STATUSES } from "@/lib/schemas";
import type { Basis, FieldSource, Item } from "@/lib/types";

export interface Draft {
  title: string;
  description: string;
  condition: Item["condition"];
  functional_status: Item["functional_status"];
  quantity: string;
  is_group: boolean;
  location: string;
  category: string;
  brand: string;
  model: string;
  material: string;
  dimensions: string;
  condition_notes: string;
  operator_notes: string;
  represents_count: string;
}

export function draftFromItem(i: Item): Draft {
  return {
    title: i.title ?? i.quick_label ?? "",
    description: i.description ?? "",
    condition: i.condition,
    functional_status: i.functional_status,
    quantity: String(i.quantity),
    is_group: i.is_group,
    location: i.location ?? "",
    category: i.category ?? "",
    brand: i.brand ?? "",
    model: i.model ?? "",
    material: i.material ?? "",
    dimensions: i.dimensions ?? "",
    condition_notes: i.condition_notes ?? "",
    operator_notes: i.operator_notes ?? "",
    represents_count: String(i.represents_count ?? 1),
  };
}

/** Convert one edited field into an API patch. */
export function fieldPatch<K extends keyof Draft>(k: K, v: Draft[K]): Record<string, unknown> {
  if (k === "represents_count") {
    const n = Math.floor(Number(v));
    return n >= 1 ? { represents_count: n } : {};
  }
  if (k === "quantity") {
    const q = Math.floor(Number(v));
    return q >= 1 ? { quantity: q, ...(q > 1 ? { is_group: true } : {}) } : {};
  }
  if (typeof v === "string") return { [k]: v.trim() || null };
  return { [k]: v };
}

const norm = (v: unknown) => (typeof v === "string" ? v.trim() : v);

/** Merge newer server values into the draft without clobbering fields being edited. */
export function mergeServer(draft: Draft, server: Draft): Draft {
  const out = { ...draft };
  (Object.keys(server) as (keyof Draft)[]).forEach((k) => {
    if (norm(draft[k]) !== norm(server[k])) (out as Record<string, unknown>)[k] = server[k];
  });
  return out;
}

function SourceBadge({ source }: { source: FieldSource | undefined }) {
  if (source === "ai")
    return (
      <Badge tone="blue" className="font-normal">
        <Sparkles className="size-3" aria-hidden /> AI draft
      </Badge>
    );
  if (source === "operator")
    return (
      <Badge tone="neutral" className="font-normal">
        <PencilLine className="size-3" aria-hidden /> Edited
      </Badge>
    );
  return null;
}

function BasisHint({ basis }: { basis: Basis | undefined }) {
  if (!basis) return null;
  if (basis === "observed")
    return (
      <span className="inline-flex items-center gap-1">
        <Eye className="size-3" aria-hidden /> Read from the photos
      </span>
    );
  if (basis === "inferred")
    return (
      <span className="inline-flex items-center gap-1 text-amber-800">
        <Lightbulb className="size-3" aria-hidden /> Inferred — please confirm
      </span>
    );
  return <span>Not visible in the photos</span>;
}

type Setter = <K extends keyof Draft>(k: K, v: Draft[K]) => void;

export function EssentialsCard({ item, draft, set, locked, status }: { item: Item; draft: Draft; set: Setter; locked?: boolean; status?: React.ReactNode }) {
  const src = (f: string) => item.field_sources[f] as FieldSource | undefined;
  const qty = Math.floor(Number(draft.quantity));
  return (
    <Card className="p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold text-stone-900">Item</h2>
        {status}
      </div>
      <fieldset disabled={locked} className="space-y-4">
        <legend className="sr-only">Item essentials</legend>
        <Field label="Title" htmlFor="f-title" badge={<SourceBadge source={src("title")} />}>
          <Input id="f-title" value={draft.title} onChange={(e) => set("title", e.target.value)} maxLength={200} className="text-base font-medium" />
        </Field>
        <Field label="Description" htmlFor="f-desc" badge={<SourceBadge source={src("description")} />}>
          <Textarea id="f-desc" value={draft.description} onChange={(e) => set("description", e.target.value)} rows={3} maxLength={5000} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Condition" htmlFor="f-condition" badge={<SourceBadge source={src("condition")} />}>
            <Select id="f-condition" value={draft.condition} onChange={(e) => set("condition", e.target.value as Draft["condition"])}>
              {CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {CONDITION_LABELS[c]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Does it work?" htmlFor="f-functional" hint="Photos can't show this.">
            <Select id="f-functional" value={draft.functional_status} onChange={(e) => set("functional_status", e.target.value as Draft["functional_status"])}>
              {FUNCTIONAL_STATUSES.map((c) => (
                <option key={c} value={c}>
                  {FUNCTIONAL_LABELS[c]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Quantity" htmlFor="f-qty" badge={<SourceBadge source={src("quantity")} />} hint={qty > 1 ? `One lot — the price covers all ${qty}` : "Pieces sold together"}>
            <Input id="f-qty" type="number" min={1} inputMode="numeric" value={draft.quantity} onChange={(e) => set("quantity", e.target.value)} />
          </Field>
          <Field label="Room" htmlFor="f-room" hint="Optional — where it is">
            <Input id="f-room" value={draft.location} onChange={(e) => set("location", e.target.value)} maxLength={80} placeholder="e.g. Garage" disabled={false} />
          </Field>
        </div>
      </fieldset>
    </Card>
  );
}

export function MoreDetails({ item, draft, set, locked, open, onToggle }: { item: Item; draft: Draft; set: Setter; locked?: boolean; open: boolean; onToggle: (open: boolean) => void }) {
  const src = (f: string) => item.field_sources[f] as FieldSource | undefined;
  const categories = CATEGORIES.includes(draft.category as (typeof CATEGORIES)[number]) || !draft.category ? CATEGORIES : [draft.category, ...CATEGORIES];
  const filled = [draft.brand, draft.model, draft.material, draft.dimensions].filter((v) => v.trim()).length;
  return (
    <details className="group rounded-xl border border-stone-200 bg-white" open={open} onToggle={(e) => onToggle((e.target as HTMLDetailsElement).open)} id="more-details">
      <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-stone-800">
        <span>
          More details <span className="font-normal text-stone-500">— brand, model, material, size, notes{filled ? ` (${filled} filled)` : ""}</span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-stone-400 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <fieldset disabled={locked} className="space-y-4 border-t border-stone-100 p-4">
        <legend className="sr-only">More details</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Brand / maker" htmlFor="f-brand" badge={<SourceBadge source={src("brand")} />} hint={<BasisHint basis={item.field_basis.brand} />}>
            <Input id="f-brand" value={draft.brand} onChange={(e) => set("brand", e.target.value)} placeholder="Unknown" />
          </Field>
          <Field label="Model" htmlFor="f-model" badge={<SourceBadge source={src("model")} />} hint={<BasisHint basis={item.field_basis.model} />}>
            <Input id="f-model" value={draft.model} onChange={(e) => set("model", e.target.value)} placeholder="Unknown" />
          </Field>
          <Field label="Material" htmlFor="f-material" badge={<SourceBadge source={src("material")} />} hint={<BasisHint basis={item.field_basis.material} />}>
            <Input id="f-material" value={draft.material} onChange={(e) => set("material", e.target.value)} placeholder="Unknown" />
          </Field>
          <Field label="Dimensions" htmlFor="f-dims" badge={<SourceBadge source={src("dimensions")} />}>
            <Input id="f-dims" value={draft.dimensions} onChange={(e) => set("dimensions", e.target.value)} placeholder="e.g. 24 in tall" />
          </Field>
          <Field label="Category" htmlFor="f-category" badge={<SourceBadge source={src("category")} />}>
            <Select id="f-category" value={draft.category} onChange={(e) => set("category", e.target.value)}>
              <option value="">Choose…</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex items-end pb-2">
            <label className="flex min-h-11 items-center gap-2 text-sm text-stone-700">
              <input type="checkbox" className="size-5 accent-brand-600" checked={draft.is_group} onChange={(e) => set("is_group", e.target.checked)} />
              Several objects sold as one lot
            </label>
          </div>
        </div>
        <Field label="Estimate as about how many things?" htmlFor="f-represents" hint="For walkthroughs: one entry like “kitchen contents” can stand for many pieces. The price is per piece; estimates multiply by this.">
          <Input id="f-represents" type="number" min={1} inputMode="numeric" value={draft.represents_count} onChange={(e) => set("represents_count", e.target.value)} className="w-32!" />
        </Field>
        <Field label="Condition notes" htmlFor="f-cnotes" badge={<SourceBadge source={src("condition_notes")} />}>
          <Textarea id="f-cnotes" value={draft.condition_notes} onChange={(e) => set("condition_notes", e.target.value)} rows={2} />
        </Field>
      </fieldset>
      <div className="border-t border-stone-100 p-4">
        <Field label="Internal notes" htmlFor="f-notes" hint="Only for your team — never printed on tags or customer reports.">
          <Textarea id="f-notes" value={draft.operator_notes} onChange={(e) => set("operator_notes", e.target.value)} rows={2} placeholder="e.g. Tested, works. Chip on lid." />
        </Field>
      </div>
    </details>
  );
}

export interface AttentionProps {
  item: Item;
  locked?: boolean;
  onResolve: (text: string) => void;
  onOpenDetails: (fieldId: string) => void;
  staleChanges: string[] | null;
}

/** Everything that needs the operator's attention, in one place, with a way to act on each. */
export function AttentionCard({ item, locked, onResolve, onOpenDetails, staleChanges }: AttentionProps) {
  const inferred = (["brand", "model", "material"] as const).filter((f) => item.field_basis[f] === "inferred" && item.field_sources[f] === "ai");
  const conditionUnknown = item.ai_draft && item.condition === "unknown";
  const any = item.missing_information.length || inferred.length || conditionUnknown || staleChanges || item.specialist_review;
  if (!any || item.status === "approved") return null;
  return (
    <Card className="border-amber-200 bg-amber-50/40 p-4 sm:p-5" data-testid="attention-card">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold text-stone-900">
        <AlertTriangle className="size-4 text-amber-600" aria-hidden /> Needs your attention
      </h2>
      <ul className="mt-3 space-y-2">
        {item.specialist_review ? (
          <li className="rounded-lg bg-violet-50 px-3 py-2 text-sm text-violet-900 ring-1 ring-violet-200">
            <span className="font-semibold">Specialist review recommended.</span> {item.specialist_review_reason ?? "Ordinary comparables may not be enough for this item."}
          </li>
        ) : null}
        {staleChanges ? (
          <li className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-sm ring-1 ring-stone-200">
            <span>The price suggestion is out of date{staleChanges.length ? ` (${staleChanges.join(", ")} changed)` : ""}.</span>
            <a href="#set-price" className="shrink-0 font-medium text-brand-700 underline underline-offset-2">
              Set price
            </a>
          </li>
        ) : null}
        {item.missing_information.map((m) => (
          <li key={m} className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-1.5 text-sm ring-1 ring-stone-200">
            <span className="text-stone-800">{m}</span>
            {!locked ? (
              <Button size="sm" variant="ghost" className="h-10 shrink-0" onClick={() => onResolve(m)} aria-label={`Mark done: ${m}`} icon={<Check className="size-4" aria-hidden />}>
                Done
              </Button>
            ) : null}
          </li>
        ))}
        {inferred.map((f) => (
          <li key={f} className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-sm ring-1 ring-stone-200">
            <span>
              <span className="capitalize">{f}</span> was inferred (&ldquo;{item[f]}&rdquo;), not read from a label.
            </span>
            <button type="button" className="shrink-0 font-medium text-brand-700 underline underline-offset-2" onClick={() => onOpenDetails(`f-${f}`)}>
              Check
            </button>
          </li>
        ))}
        {conditionUnknown ? (
          <li className="rounded-lg bg-white px-3 py-2 text-sm ring-1 ring-stone-200">Condition couldn&apos;t be judged from the photos — set it above if you can.</li>
        ) : null}
      </ul>
    </Card>
  );
}

export function WhatTheAiSaw({ item }: { item: Item }) {
  const hasAny = item.identification_evidence.length || item.visible_identifiers.length || item.ai_notes;
  if (!hasAny) return null;
  return (
    <details className="group rounded-xl border border-stone-200 bg-white">
      <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-stone-800">
        What the AI saw
        <ChevronDown className="size-4 shrink-0 text-stone-400 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-4 border-t border-stone-100 p-4 text-sm">
        {item.visible_identifiers.length ? (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Visible markings</h3>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {item.visible_identifiers.map((v, i) => (
                <li key={i} className="rounded-md bg-stone-100 px-2 py-1 font-mono text-xs text-stone-800">
                  {v.text}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {item.identification_evidence.length ? (
          <ul className="space-y-1.5">
            {item.identification_evidence.map((e, i) => (
              <li key={i} className="flex items-start gap-2 text-stone-700">
                {e.basis === "observed" ? <Eye className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden /> : <Lightbulb className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />}
                <span>
                  {e.statement} <span className={cn("text-xs", e.basis === "observed" ? "text-emerald-700" : "text-amber-700")}>({e.basis})</span>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {item.ai_notes ? <p className="text-stone-600">{item.ai_notes}</p> : null}
      </div>
    </details>
  );
}
