"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PrintButton({ saleId, type = "estimate_report" }: { saleId: string; type?: string }) {
  return (
    <Button
      icon={<Printer className="size-4" aria-hidden />}
      onClick={() => {
        void fetch(`/api/sales/${saleId}/exports`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type, item_count: 0 }) }).catch(() => undefined);
        window.print();
      }}
    >
      Print
    </Button>
  );
}
