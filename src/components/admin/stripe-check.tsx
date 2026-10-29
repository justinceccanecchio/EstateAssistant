"use client";

import { useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/client/api";

type Report = { mode: "live" | "test" | "none"; checks: { label: string; ok: boolean; detail: string }[] };

/** Runs the read-only Stripe setup check on this server. Shows no secrets; creates nothing. */
export function StripeSetupCheck() {
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <Button
        variant="secondary"
        loading={busy}
        data-testid="stripe-check"
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            setReport(await api<Report>("/api/admin/billing-check", { method: "POST" }));
          } catch (err) {
            setError(err instanceof Error ? err.message : "Check failed.");
          } finally {
            setBusy(false);
          }
        }}
      >
        Check Stripe setup
      </Button>
      {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
      {report ? (
        <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200 text-sm" data-testid="stripe-check-results">
          {report.checks.map((c) => (
            <li key={c.label} className="flex gap-2 px-3 py-2">
              {c.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="Pass" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-red-600" aria-label="Needs attention" />}
              <span>
                <span className="font-medium text-stone-900">{c.label}:</span> <span className="text-stone-600">{c.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
