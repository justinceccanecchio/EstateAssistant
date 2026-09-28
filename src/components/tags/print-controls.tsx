"use client";

import Link from "next/link";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import type { TagLayout } from "@/lib/tags";

export function PrintControls({ saleId, layout, qr, showSale, count }: { saleId: string; layout: TagLayout; qr: boolean; showSale: boolean; count: number }) {
  const href = (next: Partial<{ layout: TagLayout; qr: boolean; sale: boolean }>) => {
    const p = new URLSearchParams({
      layout: String(next.layout ?? layout),
      qr: (next.qr ?? qr) ? "1" : "0",
      sale: (next.sale ?? showSale) ? "1" : "0",
    });
    return `/sales/${saleId}/tags?${p}`;
  };
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-stone-200 bg-white p-3">
      <div className="flex rounded-lg bg-stone-100 p-1" role="group" aria-label="Tags per page">
        {([4, 8] as const).map((l) => (
          <Link key={l} href={href({ layout: l })} replace aria-current={layout === l ? "true" : undefined} className={cn("rounded-md px-3 py-1.5 text-sm font-medium", layout === l ? "bg-white shadow-sm" : "text-stone-600")}>
            {l} per page
          </Link>
        ))}
      </div>
      <Link href={href({ qr: !qr })} replace className="flex items-center gap-2 text-sm text-stone-700" role="checkbox" aria-checked={qr}>
        <span className={cn("grid size-4 place-items-center rounded border", qr ? "border-brand-600 bg-brand-600 text-white" : "border-stone-400")}>{qr ? "✓" : ""}</span>
        QR code
      </Link>
      <Link href={href({ sale: !showSale })} replace className="flex items-center gap-2 text-sm text-stone-700" role="checkbox" aria-checked={showSale}>
        <span className={cn("grid size-4 place-items-center rounded border", showSale ? "border-brand-600 bg-brand-600 text-white" : "border-stone-400")}>{showSale ? "✓" : ""}</span>
        Sale name
      </Link>
      <Button
        className="ml-auto"
        icon={<Printer className="size-4" aria-hidden />}
        onClick={() => {
          void fetch(`/api/sales/${saleId}/exports`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "tags", item_count: count }) });
          window.print();
        }}
      >
        Print {count} tag{count === 1 ? "" : "s"}
      </Button>
    </div>
  );
}
