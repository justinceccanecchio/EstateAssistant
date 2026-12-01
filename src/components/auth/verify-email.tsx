"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { api, ApiError } from "@/lib/client/api";

/** Same value as ACCOUNT_PROOF_REQUIRED in lib/services/accounts (server-only). */
const ACCOUNT_PROOF_REQUIRED = 428;

/**
 * The button on an emailed link. When the account already has a password the server
 * asks for it (428), and the person enters it or replaces it to finish.
 */
export function EmailedLinkForm({ url, body, action, testId, failure, footer }: { url: string; body: Record<string, unknown>; action: string; testId?: string; failure: string; footer?: ReactNode }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [proof, setProof] = useState<"none" | "current" | "new">("none");
  if (done) return <p role="status" className="text-sm text-emerald-800">All set. Taking you there…</p>;
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const value = String(new FormData(e.currentTarget).get("password") ?? "");
    const given = proof === "current" ? { currentPassword: value } : proof === "new" ? { newPassword: value } : {};
    try {
      const res = await api<{ redirect: string }>(url, { method: "POST", json: { ...body, ...given } });
      setDone(true);
      router.push(res.redirect);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError && err.status === ACCOUNT_PROOF_REQUIRED) setProof("current");
      else setError(err instanceof Error ? err.message : failure);
      setBusy(false);
    }
  }
  const switchTo = (next: "current" | "new") => {
    setProof(next);
    setError(null);
  };
  return (
    <form method="post" onSubmit={submit} className="space-y-3" noValidate>
      {proof === "current" ? (
        <>
          <p className="text-sm text-stone-600" data-testid="account-proof-notice">This account already has a password. Enter it to continue.</p>
          <Field label="Password" htmlFor="link-password">
            <Input key="current" id="link-password" name="password" type="password" autoComplete="current-password" required />
          </Field>
        </>
      ) : null}
      {proof === "new" ? (
        <>
          <p className="text-sm text-stone-600" data-testid="account-proof-notice">Choosing a new password removes the current one and signs out every device, so anyone else who set it loses access.</p>
          <Field label="New password" htmlFor="link-password" hint="At least 10 characters.">
            <Input key="new" id="link-password" name="password" type="password" autoComplete="new-password" minLength={10} required />
          </Field>
        </>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      ) : null}
      <Button type="submit" className="w-full" loading={busy} data-testid={testId}>
        {proof === "new" ? "Set new password and continue" : action}
      </Button>
      {proof === "current" ? (
        <button type="button" className="block w-full text-center text-sm font-medium text-brand-700 hover:underline" onClick={() => switchTo("new")} data-testid="account-proof-replace">
          Didn&apos;t create this account, or forgot the password? Choose a new one
        </button>
      ) : null}
      {proof === "new" ? (
        <button type="button" className="block w-full text-center text-sm font-medium text-brand-700 hover:underline" onClick={() => switchTo("current")}>
          I know the password
        </button>
      ) : null}
      {error ? footer : null}
    </form>
  );
}

export function ConfirmEmailButton({ token, admin = false }: { token: string; admin?: boolean }) {
  return <EmailedLinkForm url="/api/auth/verify-email/consume" body={{ token, admin }} action="Confirm my email" testId="confirm-email" failure="Couldn't confirm your email." />;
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
