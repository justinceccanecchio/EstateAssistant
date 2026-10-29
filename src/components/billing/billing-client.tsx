"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";

/** Start Stripe Checkout for a pricing choice; Stripe hosts the payment page. */
export function ChoosePlanButton({ choice, label }: { choice: "per_item" | "unlimited"; label: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <Button
        className="w-full"
        loading={busy}
        data-testid={`choose-${choice}`}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const { url } = await api<{ url: string }>("/api/billing/checkout", { method: "POST", json: { plan: choice } });
            window.location.href = url;
          } catch (err) {
            setError(err instanceof Error ? err.message : "Couldn't start checkout.");
            setBusy(false);
          }
        }}
      >
        {label}
      </Button>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Stripe's customer portal (card, invoices, cancel). Plan changes happen in the app. Shown once a company has a Stripe customer. */
export function PortalButton() {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <Button
      variant="secondary"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const { url } = await api<{ url: string }>("/api/billing/portal", { method: "POST" });
          window.location.href = url;
        } catch (err) {
          toast(err instanceof Error ? err.message : "Couldn't open billing.", "error");
          setBusy(false);
        }
      }}
    >
      Manage payment and invoices
    </Button>
  );
}
