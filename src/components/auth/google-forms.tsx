"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { api } from "@/lib/client/api";

function useGooglePost() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function post(url: string, json: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ redirect?: string }>(url, { method: "POST", json });
      if (res.redirect) {
        router.push(res.redirect);
        router.refresh();
      }
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { post, busy, error };
}

const FormError = ({ error }: { error: string | null }) =>
  error ? (
    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
      {error}
    </p>
  ) : null;

const fields = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget).entries());
};

export function GoogleSetupForm({ name, email }: { name: string; email: string }) {
  const { post, busy, error } = useGooglePost();
  return (
    <form method="post" onSubmit={(e) => post("/api/auth/google/complete", fields(e))} className="space-y-4" noValidate>
      <Field label="Business name" htmlFor="company">
        <Input id="company" name="company" autoComplete="organization" required autoFocus />
      </Field>
      <Field label="Your name" htmlFor="name">
        <Input id="name" name="name" autoComplete="name" defaultValue={name} required />
      </Field>
      <Field label="Email" htmlFor="google-email" hint="From your Google account.">
        <Input id="google-email" value={email} readOnly disabled />
      </Field>
      <FormError error={error} />
      <Button type="submit" className="w-full" loading={busy}>
        Finish setup
      </Button>
    </form>
  );
}

export function GoogleLinkForm({ hasPassword, removesPassword, canEmail }: { hasPassword: boolean; removesPassword: boolean; canEmail: boolean }) {
  const { post, busy, error } = useGooglePost();
  const [sent, setSent] = useState(false);
  return (
    <div className="space-y-5">
      {hasPassword ? (
        <form method="post" onSubmit={(e) => post("/api/auth/google/link", fields(e))} className="space-y-4" noValidate>
          <Field label="Your EstateAssistant password" htmlFor="password">
            <Input id="password" name="password" type="password" autoComplete="current-password" required autoFocus />
          </Field>
          <Button type="submit" className="w-full" loading={busy}>
            Connect Google
          </Button>
        </form>
      ) : null}
      {sent ? (
        <p role="status" className="rounded-lg bg-brand-50 p-4 text-sm text-stone-800" data-testid="link-email-sent">
          Check your inbox and open the link in this browser. It expires in 30 minutes.
        </p>
      ) : canEmail ? (
        <div className="space-y-2">
          <Button type="button" variant="secondary" className="w-full" disabled={busy} onClick={async () => setSent(await post("/api/auth/google/link/email", {}))}>
            Email me a link instead
          </Button>
          <p className="text-xs text-stone-500" data-testid="link-email-hint">
            {removesPassword ? "This account's email was never confirmed, so an emailed link removes the current password and signs out every device. To keep the password, enter it above." : "Your password keeps working either way."}
          </p>
        </div>
      ) : null}
      {!hasPassword && !canEmail ? <p className="text-sm text-stone-700">Email isn&apos;t set up on this server, so this account can&apos;t be connected right now.</p> : null}
      <FormError error={error} />
    </div>
  );
}

export function GoogleLinkConfirm({ proof, removesPassword }: { proof: string; removesPassword: boolean }) {
  const { post, busy, error } = useGooglePost();
  return (
    <div className="space-y-4">
      {removesPassword ? (
        <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950" data-testid="claim-warning">
          <p className="font-medium">This account&apos;s email was never confirmed, so someone else could have created it with your address.</p>
          <p className="mt-2">Connecting here removes the current password and signs out every device. The business, projects and plan stay. You can set a new password later with Forgot password.</p>
          <p className="mt-2">
            Know the password and want to keep it?{" "}
            <Link href="/signin/link-google" className="font-medium underline">
              Enter it instead
            </Link>
            .
          </p>
        </div>
      ) : (
        <p className="text-sm text-stone-600">Your password, if you have one, keeps working alongside Google.</p>
      )}
      <FormError error={error} />
      <Button type="button" className="w-full" loading={busy} onClick={() => post("/api/auth/google/link/confirm", { token: proof })}>
        {removesPassword ? "Remove password and connect Google" : "Connect Google"}
      </Button>
    </div>
  );
}
