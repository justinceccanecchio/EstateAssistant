"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";

export function ChoosePlanButton({ plan, label, current }: { plan: "professional" | "business"; label: string; current: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <Button
        className="w-full"
        variant={current ? "secondary" : "primary"}
        disabled={current}
        loading={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const res = await api<{ url: string; simulated?: boolean }>("/api/billing/checkout", { method: "POST", json: { plan } });
            if (res.simulated) {
              router.push(res.url);
              router.refresh();
            } else window.location.href = res.url;
          } catch (err) {
            setError(err instanceof Error ? err.message : "Couldn't start checkout.");
            setBusy(false);
          }
        }}
      >
        {current ? "Current plan" : label}
      </Button>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}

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

export function OverageToggle({ allowed, disabled }: { allowed: boolean; disabled: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [value, setValue] = useState(allowed);
  return (
    <label className="flex items-start gap-3 text-sm">
      <input
        type="checkbox"
        className="mt-0.5 size-5 accent-brand-600"
        checked={value}
        disabled={disabled}
        onChange={async (e) => {
          const next = e.target.checked;
          setValue(next);
          try {
            await api("/api/billing/overage", { method: "POST", json: { allowed: next } });
            toast(next ? "Overage allowed" : "Overage off");
            router.refresh();
          } catch (err) {
            setValue(!next);
            toast(err instanceof Error ? err.message : "Couldn't change it.", "error");
          }
        }}
      />
      <span>
        <span className="font-medium text-stone-900">Allow analysis past the monthly allowance</span>
        <span className="block text-stone-600">Extra items are billed with your next invoice. When off, new AI analysis pauses at the limit (manual pricing keeps working).</span>
      </span>
    </label>
  );
}

export function BillingSimulator() {
  const router = useRouter();
  const toast = useToast();
  const [status, setStatus] = useState("active");
  const [plan, setPlan] = useState("business");
  const [busy, setBusy] = useState(false);
  return (
    <div className="rounded-xl border border-dashed border-violet-300 bg-violet-50/60 p-4" data-testid="billing-simulator">
      <p className="text-sm font-semibold text-violet-900">Billing simulator (local demo mode, no Stripe keys)</p>
      <p className="mt-1 text-sm text-violet-900/80">Try what your team sees in each billing state. Nothing is charged.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Select aria-label="Simulated status" value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 w-auto! text-sm">
          <option value="active">Active subscription</option>
          <option value="trialing">Fresh trial</option>
          <option value="trial_expired">Trial ended</option>
          <option value="past_due">Payment failed</option>
          <option value="canceled">Canceled</option>
        </Select>
        <Select aria-label="Simulated plan" value={plan} onChange={(e) => setPlan(e.target.value)} className="h-9 w-auto! text-sm" disabled={status !== "active"}>
          <option value="professional">Professional</option>
          <option value="business">Business</option>
          <option value="enterprise">Enterprise</option>
        </Select>
        <Button
          size="sm"
          variant="secondary"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api("/api/billing/simulate", { method: "POST", json: { status, plan: status === "active" ? plan : undefined } });
              toast("Billing state changed");
              router.refresh();
            } catch (err) {
              toast(err instanceof Error ? err.message : "Couldn't simulate.", "error");
            } finally {
              setBusy(false);
            }
          }}
        >
          Apply
        </Button>
      </div>
    </div>
  );
}
