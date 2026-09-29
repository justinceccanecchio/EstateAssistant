"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ChevronDown, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { formatMoney, itemNumber } from "@/lib/format";
import type { TagLayout } from "@/lib/tags";

interface TagChoice {
  id: string;
  number: number;
  title: string;
  price: number;
  location: string | null;
}

export function PrintControls({
  saleId,
  layout,
  qr,
  showSale,
  showRoom,
  approved,
  selectedIds,
  explicitSelection,
  pageCount,
  skipped,
}: {
  saleId: string;
  layout: TagLayout;
  qr: boolean;
  showSale: boolean;
  showRoom: boolean;
  approved: TagChoice[];
  selectedIds: string[];
  explicitSelection: boolean;
  pageCount: number;
  skipped: number;
}) {
  const router = useRouter();
  const [chooseOpen, setChooseOpen] = useState(explicitSelection);
  const [requested, setRequested] = useState(false);
  const go = (next: Partial<{ layout: TagLayout; qr: boolean; sale: boolean; room: boolean; items: string[] | null }>) => {
    const items = next.items !== undefined ? next.items : explicitSelection ? selectedIds : null;
    const p = new URLSearchParams({
      layout: String(next.layout ?? layout),
      qr: (next.qr ?? qr) ? "1" : "0",
      sale: (next.sale ?? showSale) ? "1" : "0",
      room: (next.room ?? showRoom) ? "1" : "0",
    });
    if (items && items.length !== approved.length) p.set("items", items.join(","));
    router.replace(`/sales/${saleId}/tags?${p}`, { scroll: false });
  };
  const toggleItem = (id: string, on: boolean) => {
    const set = new Set(selectedIds);
    if (on) set.add(id);
    else set.delete(id);
    go({ items: approved.filter((a) => set.has(a.id)).map((a) => a.id) });
  };

  return (
    <div className="mt-4 space-y-3">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-stone-200 bg-white p-3">
        <div className="flex rounded-lg bg-stone-100 p-1" role="group" aria-label="Tags per page">
          {([4, 8] as const).map((l) => (
            <button key={l} type="button" onClick={() => go({ layout: l })} aria-pressed={layout === l} className={cn("min-h-10 rounded-md px-3 text-sm font-medium", layout === l ? "bg-white shadow-sm" : "text-stone-600")}>
              {l} per page
            </button>
          ))}
        </div>
        <Toggle label="Sale name" checked={showSale} onChange={(v) => go({ sale: v })} />
        <Toggle label="Room" checked={showRoom} onChange={(v) => go({ room: v })} />
        <Toggle label="QR code" checked={qr} onChange={(v) => go({ qr: v })} />
        <Button
          className="ml-auto"
          disabled={selectedIds.length === 0}
          icon={<Printer className="size-4" aria-hidden />}
          onClick={() => {
            void fetch(`/api/sales/${saleId}/exports`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "tags", item_count: selectedIds.length }) });
            setRequested(true);
            window.print();
          }}
        >
          Print {selectedIds.length} tag{selectedIds.length === 1 ? "" : "s"}
        </Button>
      </div>

      <p className="text-sm text-stone-600" data-testid="tag-summary">
        {selectedIds.length} of {approved.length} approved tag{approved.length === 1 ? "" : "s"} selected · {pageCount} letter page{pageCount === 1 ? "" : "s"}, {layout} per page
        {skipped ? ` · ${skipped} item${skipped === 1 ? "" : "s"} not approved yet (skipped)` : ""}
        {requested ? " · print dialog opened (logged as “print requested”)" : ""}
      </p>
      {qr ? <p className="text-xs text-stone-500">QR codes open the item in EstateAssistant&apos;s operator view — useful for your team, not for shoppers.</p> : null}

      <div className="rounded-xl border border-stone-200 bg-white">
        <button type="button" onClick={() => setChooseOpen((o) => !o)} aria-expanded={chooseOpen} className="flex min-h-12 w-full items-center justify-between px-4 text-sm font-semibold text-stone-800">
          Choose which tags to print
          <ChevronDown className={cn("size-4 text-stone-400 transition-transform", chooseOpen && "rotate-180")} aria-hidden />
        </button>
        {chooseOpen ? (
          <div className="border-t border-stone-100 p-3">
            <div className="mb-2 flex gap-3 text-sm">
              <button type="button" className="min-h-10 font-medium text-brand-700 underline" onClick={() => go({ items: null })}>
                Select all
              </button>
              <button type="button" className="min-h-10 font-medium text-brand-700 underline" onClick={() => go({ items: [] })}>
                Clear
              </button>
            </div>
            <ul className="grid gap-1 sm:grid-cols-2" aria-label="Approved items">
              {approved.map((a) => (
                <li key={a.id}>
                  <label className="flex min-h-11 items-center gap-2.5 rounded-md px-2 text-sm hover:bg-stone-50">
                    <input type="checkbox" className="size-5 accent-brand-600" checked={selectedIds.includes(a.id)} onChange={(e) => toggleItem(a.id, e.target.checked)} />
                    <span className="font-mono text-stone-500">#{itemNumber(a.number)}</span>
                    <span className="min-w-0 flex-1 truncate">{a.title}</span>
                    <span className="tabular-nums font-medium">{formatMoney(a.price)}</span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-10 items-center gap-2 text-sm text-stone-700">
      <input type="checkbox" className="size-5 accent-brand-600" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}
