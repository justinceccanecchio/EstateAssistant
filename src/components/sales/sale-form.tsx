"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";
import type { Sale } from "@/lib/types";

type Values = { name: string; address: string; city: string; state: string; zip: string; start_date: string; end_date: string; notes: string; client_name: string; mode: "full" | "walkthrough" };

export function SaleForm({ sale, onDone }: { sale?: Sale; onDone?: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [values, setValues] = useState<Values>({
    name: sale?.name ?? "",
    address: sale?.address ?? "",
    city: sale?.city ?? "",
    state: sale?.state ?? "",
    zip: sale?.zip ?? "",
    start_date: sale?.start_date ?? "",
    end_date: sale?.end_date ?? "",
    notes: sale?.notes ?? "",
    client_name: sale?.client_name ?? "",
    mode: sale?.mode ?? "full",
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof Values) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValues((v) => ({ ...v, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!values.name.trim()) {
      setError("Give the project a name");
      return;
    }
    setSaving(true);
    try {
      if (sale) {
        const { mode: _mode, ...patch } = values;
        void _mode;
        await api(`/api/sales/${sale.id}`, { method: "PATCH", json: patch });
        toast("Project updated");
        router.refresh();
        onDone?.();
        setSaving(false);
      } else {
        const created = await api<{ sale: Sale }>("/api/sales", { method: "POST", json: values });
        // Straight to uploading photos (walkthroughs start on the estimate).
        router.push(values.mode === "walkthrough" ? `/sales/${created.sale.id}/estimate` : `/sales/${created.sale.id}/import`);
      }
    } catch (err) {
      toast((err as Error).message, "error");
      setSaving(false);
    }
  }

  const details = (
    <>
      {!sale ? (
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-stone-700">What kind of project is this?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {(
              [
                ["full", "Full inventory", "Photograph and price every item."],
                ["walkthrough", "Walkthrough estimate", "Quick visit for a prospective client: key items plus rough counts."],
              ] as const
            ).map(([id, label, text]) => (
              <label key={id} className={`flex cursor-pointer gap-3 rounded-lg border p-3 text-sm ${values.mode === id ? "border-brand-500 bg-brand-50" : "border-stone-300 bg-white"}`}>
                <input type="radio" name="mode" value={id} checked={values.mode === id} onChange={() => setValues((v) => ({ ...v, mode: id }))} className="mt-0.5 accent-brand-600" />
                <span>
                  <span className="block font-medium text-stone-900">{label}</span>
                  <span className="text-stone-600">{text}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      <Field label="Client (optional)" htmlFor="sale-client" hint="Shown on the estimate and settlement reports.">
        <Input id="sale-client" value={values.client_name} onChange={set("client_name")} maxLength={160} placeholder="e.g. The Hartley family" />
      </Field>

      <fieldset className="space-y-4">
        <Field label="Street address" htmlFor="sale-address">
          <Input id="sale-address" value={values.address} onChange={set("address")} autoComplete="street-address" />
        </Field>
        <div className="grid grid-cols-6 gap-3">
          <Field label="City" htmlFor="sale-city" className="col-span-6 sm:col-span-3">
            <Input id="sale-city" value={values.city} onChange={set("city")} autoComplete="address-level2" />
          </Field>
          <Field label="State" htmlFor="sale-state" className="col-span-3 sm:col-span-1">
            <Input id="sale-state" value={values.state} onChange={set("state")} autoComplete="address-level1" maxLength={40} />
          </Field>
          <Field label="ZIP" htmlFor="sale-zip" className="col-span-3 sm:col-span-2">
            <Input id="sale-zip" value={values.zip} onChange={set("zip")} inputMode="numeric" autoComplete="postal-code" maxLength={12} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start date" htmlFor="sale-start">
            <Input id="sale-start" type="date" value={values.start_date} onChange={set("start_date")} />
          </Field>
          <Field label="End date" htmlFor="sale-end">
            <Input id="sale-end" type="date" value={values.end_date} min={values.start_date || undefined} onChange={set("end_date")} />
          </Field>
        </div>
        <Field label="Internal notes" htmlFor="sale-notes" hint="Only visible to your team.">
          <Textarea id="sale-notes" value={values.notes} onChange={set("notes")} rows={3} />
        </Field>
      </fieldset>

    </>
  );

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <Field label="Project name" htmlFor="sale-name" error={error} hint="Something you'll recognize, like the house or family name.">
        <Input
          id="sale-name"
          name="name"
          autoFocus={!sale}
          value={values.name}
          onChange={(e) => {
            setError(null);
            set("name")(e);
          }}
          placeholder="e.g. Maple Street estate"
          aria-invalid={Boolean(error)}
          maxLength={120}
          className="h-12 text-base"
        />
      </Field>

      {sale ? (
        <div className="space-y-5">{details}</div>
      ) : (
        <details className="group rounded-lg border border-stone-200 bg-stone-50/50 p-3" data-testid="project-more-details">
          <summary className="cursor-pointer text-sm font-medium text-stone-700">Add details (optional)</summary>
          <div className="mt-4 space-y-5">{details}</div>
        </details>
      )}

      <div className="flex gap-3">
        <Button type="submit" size="lg" loading={saving} className="flex-1 sm:flex-none">
          {sale ? "Save changes" : "Create project"}
        </Button>
        {onDone ? (
          <Button variant="ghost" size="lg" onClick={onDone}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
