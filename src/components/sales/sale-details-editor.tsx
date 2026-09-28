"use client";

import { useState } from "react";
import { Pencil, X } from "lucide-react";
import type { Sale } from "@/lib/types";
import { SaleForm } from "./sale-form";

/** Inline editor for sale details — no modal, expands in place. */
export function SaleDetailsEditor({ sale }: { sale: Sale }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline" aria-expanded={open}>
        {open ? <X className="size-3.5" aria-hidden /> : <Pencil className="size-3.5" aria-hidden />}
        {open ? "Close" : "Edit details"}
      </button>
      {open ? (
        <div className="mt-3 w-full basis-full rounded-xl border border-stone-200 bg-white p-4 sm:max-w-xl">
          <SaleForm sale={sale} onDone={() => setOpen(false)} />
        </div>
      ) : null}
    </>
  );
}
