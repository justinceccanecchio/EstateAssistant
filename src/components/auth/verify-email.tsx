"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/client/api";

export function ConfirmEmailButton({ token, admin = false }: { token: string; admin?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  if (done) return <p role="status" className="text-sm text-emerald-800">Email confirmed. Sign in to continue.</p>;
  return (
    <div className="space-y-3">
      {error ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      ) : null}
      <Button
        className="w-full"
        loading={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const res = await api<{ redirect: string }>("/api/auth/verify-email/consume", { method: "POST", json: { token, admin } });
            setDone(true);
            router.push(res.redirect);
            router.refresh();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Couldn't confirm your email.");
            setBusy(false);
          }
        }}
        data-testid="confirm-email"
      >
        Confirm my email
      </Button>
    </div>
  );
}

/** For an approved administrator whose email isn't confirmed yet. */
export function SendVerificationButton() {
  const [state, setState] = useState<"idle" | "busy" | "sent" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);
  return (
    <span>
      <button
        type="button"
        className="font-semibold underline underline-offset-2 disabled:opacity-60"
        disabled={state === "busy" || state === "sent"}
        onClick={async () => {
          setState("busy");
          try {
            await api("/api/auth/verify-email", { method: "POST" });
            setState("sent");
            setMessage("Check your inbox for the confirmation link.");
          } catch (err) {
            setState("error");
            setMessage(err instanceof Error ? err.message : "Couldn't send the email.");
          }
        }}
        data-testid="send-verification"
      >
        {state === "sent" ? "Email sent" : state === "busy" ? "Sending…" : "Send confirmation email"}
      </button>
      {message ? <span className="ml-2">{message}</span> : null}
    </span>
  );
}
