"use client";

import { forwardRef, useEffect, useImperativeHandle, useState } from "react";
import { Check, Eye, Lightbulb, PencilLine, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { CONDITION_LABELS, FUNCTIONAL_LABELS } from "@/lib/format";
import { CATEGORIES, CONDITIONS, FUNCTIONAL_STATUSES } from "@/lib/schemas";
import type { Basis, FieldSource, Item } from "@/lib/types";

type Draft = {
  title: string;
  category: string;
  description: string;
  brand: string;
  model: string;
  material: string;
  dimensions: string;
  condition: Item["condition"];
  condition_notes: string;
  functional_status: Item["functional_status"];
  quantity: string;
  is_group: boolean;
  operator_notes: string;
};

function fromItem(i: Item): Draft {
  return {
    title: i.title ?? i.quick_label ?? "",
    category: i.category ?? "",
    description: i.description ?? "",
    brand: i.brand ?? "",
    model: i.model ?? "",
    material: i.material ?? "",
    dimensions: i.dimensions ?? "",
    condition: i.condition,
    condition_notes: i.condition_notes ?? "",
    functional_status: i.functional_status,
    quantity: String(i.quantity),
    is_group: i.is_group,
    operator_notes: i.operator_notes ?? "",
  };
}

function toPatch(d: Draft, i: Item) {
  const orig = fromItem(i);
  const patch: Record<string, unknown> = {};
  (Object.keys(d) as (keyof Draft)[]).forEach((k) => {
    if (d[k] === orig[k]) return;
    if (k === "quantity") patch.quantity = Math.max(1, Number(d.quantity) || 1);
    else if (typeof d[k] === "string") patch[k] = (d[k] as string).trim() || null;
    else patch[k] = d[k];
  });
  return patch;
}

export interface ItemDetailsHandle {
  /** Save pending edits (used before approval). Returns the updated item or null if nothing changed. */
  saveIfDirty(): Promise<Item | null>;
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
        <Eye className="size-3" aria-hidden /> Observed in photos
      </span>
    );
  if (basis === "inferred")
    return (
      <span className="inline-flex items-center gap-1">
        <Lightbulb className="size-3" aria-hidden /> Inferred — please confirm
      </span>
    );
  return <span>Not visible in photos</span>;
}

export const ItemDetailsForm = forwardRef<ItemDetailsHandle, { item: Item; onSaved: (item: Item) => void; disabled?: boolean }>(function ItemDetailsForm(
  { item, onSaved, disabled },
  ref,
) {
  const toast = useToast();
  const [draft, setDraft] = useState<Draft>(() => fromItem(item));
  // The server version the draft started from. Dirtiness is measured against
  // this snapshot, so a newer server copy (e.g. a finished analysis) is not
  // mistaken for operator edits.
  const [base, setBase] = useState<Item>(item);
  const [saving, setSaving] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const patch = toPatch(draft, base);
  const dirty = Object.keys(patch).length > 0;

  // Newer server data and no unsaved edits → show the new values.
  if (item.updated_at !== base.updated_at && !dirty) {
    setBase(item);
    setDraft(fromItem(item));
  }

  async function save(): Promise<Item | null> {
    if (!dirty) return null;
    setSaving(true);
    try {
      const res = await api<{ item: Item }>(`/api/items/${item.id}`, { method: "PATCH", json: patch });
      setBase(res.item);
      setDraft(fromItem(res.item));
      onSaved(res.item);
      return res.item;
    } finally {
      setSaving(false);
    }
  }

  useImperativeHandle(ref, () => ({ saveIfDirty: save }));

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const src = (f: string) => (item.field_sources[f] as FieldSource | undefined) ?? undefined;
  const hasPendingDraft = Object.values(item.field_sources).some((s) => s === "ai");
  const categories = CATEGORIES.includes(draft.category as (typeof CATEGORIES)[number]) || !draft.category ? CATEGORIES : [draft.category, ...CATEGORIES];

  return (
    <Card>
      <CardHeader
        title="Item information"
        description={item.ai_draft ? (hasPendingDraft ? "AI draft — check the highlighted fields." : "Reviewed by you.") : "Fill in what you know, or run AI analysis."}
        action={
          hasPendingDraft && !dirty ? (
            <Button
              size="sm"
              variant="secondary"
              loading={accepting}
              disabled={disabled}
              icon={<Check className="size-4" aria-hidden />}
              onClick={async () => {
                setAccepting(true);
                try {
                  const res = await api<{ item: Item }>(`/api/items/${item.id}/accept-draft`, { method: "POST" });
                  onSaved(res.item);
                  toast("Draft accepted");
                } catch (e) {
                  toast((e as Error).message, "error");
                } finally {
                  setAccepting(false);
                }
              }}
            >
              Accept Draft
            </Button>
          ) : null
        }
      />
      <form
        className="space-y-4 p-4 sm:p-5"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            if (await save()) toast("Changes saved");
          } catch (err) {
            toast((err as Error).message, "error");
          }
        }}
      >
        <fieldset disabled={disabled} className="space-y-4">
          <Field label="Title" htmlFor="f-title" badge={<SourceBadge source={src("title")} />}>
            <Input id="f-title" value={draft.title} onChange={(e) => set("title", e.target.value)} maxLength={200} className="text-base font-medium" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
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
            <Field label="Quantity" htmlFor="f-qty" badge={<SourceBadge source={src("quantity")} />} hint="Pieces sold together as this item">
              <div className="flex items-center gap-3">
                <Input id="f-qty" type="number" min={1} inputMode="numeric" value={draft.quantity} onChange={(e) => set("quantity", e.target.value)} className="w-24" />
                <label className="flex items-center gap-2 text-sm text-stone-700">
                  <input type="checkbox" className="size-4 accent-brand-600" checked={draft.is_group} onChange={(e) => set("is_group", e.target.checked)} />
                  Grouped item
                </label>
              </div>
            </Field>
          </div>
          <Field label="Description" htmlFor="f-desc" badge={<SourceBadge source={src("description")} />}>
            <Textarea id="f-desc" value={draft.description} onChange={(e) => set("description", e.target.value)} rows={4} maxLength={5000} />
          </Field>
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
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Condition" htmlFor="f-condition" badge={<SourceBadge source={src("condition")} />}>
              <Select id="f-condition" value={draft.condition} onChange={(e) => set("condition", e.target.value as Draft["condition"])}>
                {CONDITIONS.map((c) => (
                  <option key={c} value={c}>
                    {CONDITION_LABELS[c]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Does it work?" htmlFor="f-functional" hint="AI never decides this from photos.">
              <Select id="f-functional" value={draft.functional_status} onChange={(e) => set("functional_status", e.target.value as Draft["functional_status"])}>
                {FUNCTIONAL_STATUSES.map((c) => (
                  <option key={c} value={c}>
                    {FUNCTIONAL_LABELS[c]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Condition notes" htmlFor="f-cnotes" badge={<SourceBadge source={src("condition_notes")} />}>
            <Textarea id="f-cnotes" value={draft.condition_notes} onChange={(e) => set("condition_notes", e.target.value)} rows={2} />
          </Field>
          <Field label="Operator notes" htmlFor="f-notes" hint="Internal — not printed on tags.">
            <Textarea id="f-notes" value={draft.operator_notes} onChange={(e) => set("operator_notes", e.target.value)} rows={2} placeholder="e.g. Tested, works. Chip on lid." />
          </Field>
        </fieldset>
        <div className={cn("flex items-center gap-3", dirty && "sticky bottom-20 z-10 -mx-4 border-t border-stone-200 bg-white/95 px-4 py-2 backdrop-blur sm:bottom-0 sm:-mx-5 sm:px-5")}>
          <Button type="submit" disabled={!dirty || disabled} loading={saving} variant={dirty ? "primary" : "secondary"}>
            Save Changes
          </Button>
          {dirty ? (
            <>
              <span className="text-sm text-amber-700">Unsaved changes</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setBase(item);
                  setDraft(fromItem(item));
                }}
              >
                Discard
              </Button>
            </>
          ) : null}
        </div>
      </form>
    </Card>
  );
});
