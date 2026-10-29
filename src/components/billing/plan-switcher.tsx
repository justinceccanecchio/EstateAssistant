"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/client/api";

type Choice = "per_item" | "unlimited";
type Preview = { to: Choice; effective: "now" | "period_end"; effectiveAt: number; chargeNowCents: number; lines: string[] };

const LABEL: Record<Choice, string> = { per_item: "Pay per item ($0.10 per item)", unlimited: "Unlimited ($99/month)" };

/** Change plan in the app: review the exact charge and date, then confirm. */
export function PlanSwitcher({ current, pending }: { current: Choice; pending: { at: number } | null }) {
  const router = useRouter();
  const to: Choice = current === "per_item" ? "unlimited" : "per_item";
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const call = async <T,>(json: unknown) => api<T>("/api/billing/switch", { method: "POST", json });
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };
  const date = (unix: number) => new Date(unix * 1000).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

  if (pending) {
    return (
      <div className="space-y-3" data-testid="pending-switch">
        <p className="text-sm text-stone-700">
          Switching to <strong>pay per item</strong> on <strong>{date(pending.at)}</strong>. Unlimited stays active until then.
        </p>
        <Button variant="secondary" loading={busy} onClick={() => run(async () => { await call({ action: "keep_unlimited" }); router.refresh(); })}>
          Keep Unlimited
        </Button>
        {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="plan-switcher">
      {done ? <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900" data-testid="switch-done">{done}</p> : null}
      {!preview ? (
        <Button variant="secondary" loading={busy} data-testid={`switch-to-${to}`} onClick={() => run(async () => setPreview(await call<Preview>({ action: "preview", to })))}>
          Switch to {LABEL[to]}
        </Button>
      ) : (
        <div className="space-y-3 rounded-lg border border-stone-200 bg-stone-50 p-4" data-testid="switch-preview">
          <p className="font-medium text-stone-900">
            Switch to {LABEL[preview.to]} — {preview.effective === "now" ? "starts today" : `starts ${date(preview.effectiveAt)}`}
          </p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-stone-700">
            {preview.lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button
              loading={busy}
              data-testid="confirm-switch"
              onClick={() =>
                run(async () => {
                  const r = await call<{ switched: "now" | "scheduled"; at?: number }>({ action: "confirm", to: preview.to, expectedChargeCents: preview.chargeNowCents });
                  setPreview(null);
                  setDone(r.switched === "now" ? `You're on ${LABEL[preview.to]} now.` : `Done. You'll switch to ${LABEL[preview.to]} on ${date(r.at ?? preview.effectiveAt)}.`);
                  router.refresh();
                })
              }
            >
              {preview.chargeNowCents ? `Confirm and pay $${(preview.chargeNowCents / 100).toFixed(2)}` : "Confirm switch"}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setPreview(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
    </div>
  );
}
