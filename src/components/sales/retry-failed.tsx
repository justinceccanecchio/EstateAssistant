"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/client/api";

/** Retry only the items whose analysis failed; finished items aren't re-run. */
export function RetryFailed({ saleId, ids }: { saleId: string; ids: string[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900" role="status" data-testid="failed-items">
      <span>
        {ids.length} item{ids.length === 1 ? "" : "s"} couldn&apos;t be analyzed. Photos and details are saved.
        {error ? <span className="mt-1 block font-medium">{error}</span> : null}
      </span>
      <Button
        size="sm"
        variant="secondary"
        loading={busy}
        icon={<RotateCcw className="size-4" aria-hidden />}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await api(`/api/sales/${saleId}/bulk`, { method: "POST", json: { ids, action: "analyze" } });
            router.refresh();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Couldn't retry. Try again.");
          } finally {
            setBusy(false);
          }
        }}
      >
        Retry {ids.length === 1 ? "it" : `these ${ids.length}`}
      </Button>
    </div>
  );
}
