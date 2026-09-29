"use client";

import Link from "next/link";
import { FileDown, Printer } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { cn } from "@/lib/cn";

export function ReportToolbar({ saleId, evidence, notes, room, count }: { saleId: string; evidence: boolean; notes: boolean; room: boolean; count: number }) {
  const q = (e: boolean, n: boolean, r = room) => `/sales/${saleId}/report?${new URLSearchParams({ type: e ? "evidence" : "inventory", notes: n ? "1" : "0", room: r ? "1" : "0" })}`;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-stone-200 bg-white p-3">
      <div className="flex rounded-lg bg-stone-100 p-1" role="group" aria-label="Report type">
        <Link href={q(false, notes)} replace className={cn("rounded-md px-3 py-1.5 text-sm font-medium", !evidence ? "bg-white shadow-sm" : "text-stone-600")} aria-current={!evidence ? "true" : undefined}>
          Inventory
        </Link>
        <Link href={q(true, notes)} replace className={cn("rounded-md px-3 py-1.5 text-sm font-medium", evidence ? "bg-white shadow-sm" : "text-stone-600")} aria-current={evidence ? "true" : undefined}>
          Pricing evidence
        </Link>
      </div>
      <Link href={q(evidence, !notes)} replace className="flex items-center gap-2 text-sm text-stone-700" role="checkbox" aria-checked={notes}>
        <span className={cn("grid size-4 place-items-center rounded border text-[10px]", notes ? "border-brand-600 bg-brand-600 text-white" : "border-stone-400")}>{notes ? "✓" : ""}</span>
        Include internal notes
      </Link>
      <Link href={q(evidence, notes, !room)} replace className="flex items-center gap-2 text-sm text-stone-700" role="checkbox" aria-checked={room}>
        <span className={cn("grid size-4 place-items-center rounded border text-[10px]", room ? "border-brand-600 bg-brand-600 text-white" : "border-stone-400")}>{room ? "✓" : ""}</span>
        Show rooms
      </Link>
      <div className="ml-auto flex gap-2">
        {!evidence ? (
          <ButtonLink href={`/api/sales/${saleId}/export/pdf?notes=${notes ? 1 : 0}`} variant="secondary" icon={<FileDown className="size-4" aria-hidden />} prefetch={false}>
            Download PDF
          </ButtonLink>
        ) : null}
        <Button
          icon={<Printer className="size-4" aria-hidden />}
          onClick={() => {
            void fetch(`/api/sales/${saleId}/exports`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ type: evidence ? "evidence_report" : "report_print", item_count: count }),
            });
            window.print();
          }}
        >
          Print
        </Button>
      </div>
    </div>
  );
}
