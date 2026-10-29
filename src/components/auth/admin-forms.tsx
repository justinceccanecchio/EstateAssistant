"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { api } from "@/lib/client/api";

function useForm<T>(url: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>, extra: Record<string, unknown> = {}): Promise<T | null> {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      return await api<T>(url, { method: "POST", json: { ...Object.fromEntries(new FormData(e.currentTarget).entries()), ...extra } });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      return null;
    } finally {
      setBusy(false);
    }
  }
  return { submit, busy, error };
}

function Alert({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" data-testid="form-error">
      {error}
    </p>
  ) : null;
}

export function AdminSignInForm({ next }: { next?: string }) {
  const router = useRouter();
  const { submit, busy, error } = useForm<{ redirect: string }>("/api/admin/auth/signin");
  return (
    <form method="post"
      onSubmit={async (e) => {
        const r = await submit(e, { next });
        if (r) {
          router.push(r.redirect);
          router.refresh();
        }
      }}
      className="space-y-4"
      noValidate
    >
      <Field label="Email" htmlFor="admin-email">
        <Input id="admin-email" name="email" type="email" autoComplete="email" required />
      </Field>
      <Field label="Password" htmlFor="admin-password">
        <Input id="admin-password" name="password" type="password" autoComplete="current-password" required />
      </Field>
      <Alert error={error} />
      <Button type="submit" className="w-full" loading={busy}>
        Sign in
      </Button>
      <div className="flex flex-wrap justify-between gap-2 text-sm">
        <Link href="/admin/create" className="font-medium text-brand-700 hover:underline">
          Create admin account
        </Link>
        <Link href="/admin/forgot" className="text-stone-600 hover:underline">
          Forgot password?
        </Link>
      </div>
    </form>
  );
}

type CreateResult = { status: "created" | "exists"; verified: boolean; emailConfigured: boolean };

export function AdminCreateForm() {
  const { submit, busy, error } = useForm<CreateResult>("/api/admin/auth/create");
  const [done, setDone] = useState<CreateResult | null>(null);
  if (done)
    return (
      <div className="space-y-3 text-sm" role="status" data-testid="create-result">
        {done.status === "exists" ? (
          <p>An account with this email already exists, and we kept it as it is. {done.verified ? "Sign in with its password." : done.emailConfigured ? "We've emailed a new confirmation link—confirm your address, then sign in." : "Its email isn't confirmed yet."}</p>
        ) : done.emailConfigured ? (
          <p>
            <strong>Check your email.</strong> We sent a confirmation link that works once and expires in 24 hours. After you confirm, sign in to reach the dashboard.
          </p>
        ) : (
          <p className="rounded-lg bg-amber-50 p-3 text-amber-900">
            Your account was created, but <strong>email isn&apos;t set up on this server</strong>, so no confirmation link could be sent. Admin access stays off until an administrator configures email; then use “Forgot password?” or sign in to get a confirmation link.
          </p>
        )}
        <Link href="/admin/signin" className="font-medium text-brand-700 hover:underline">
          Go to admin sign-in
        </Link>
      </div>
    );
  return (
    <form method="post"
      onSubmit={async (e) => {
        const r = await submit(e);
        if (r) setDone(r);
      }}
      className="space-y-4"
      noValidate
    >
      <Field label="Your name" htmlFor="create-name">
        <Input id="create-name" name="name" autoComplete="name" required />
      </Field>
      <Field label="Approved email" htmlFor="create-email" hint="Only approved EstateAssistant administrator addresses can be used.">
        <Input id="create-email" name="email" type="email" autoComplete="email" required />
      </Field>
      <Field label="Password" htmlFor="create-password" hint="At least 10 characters.">
        <Input id="create-password" name="password" type="password" autoComplete="new-password" minLength={10} required />
      </Field>
      <Alert error={error} />
      <Button type="submit" className="w-full" loading={busy}>
        Create admin account
      </Button>
    </form>
  );
}

export function ForgotPasswordForm({ audience }: { audience: "admin" | "customer" }) {
  const { submit, busy, error } = useForm<{ ok: true }>("/api/auth/password/forgot");
  const [sent, setSent] = useState(false);
  if (sent)
    return (
      <p role="status" className="text-sm text-stone-700" data-testid="reset-sent">
        If an account uses that address, we&apos;ve emailed a link to choose a new password. It works once and expires in 30 minutes.
      </p>
    );
  return (
    <form method="post"
      onSubmit={async (e) => {
        if (await submit(e, { audience })) setSent(true);
      }}
      className="space-y-4"
      noValidate
    >
      <Field label="Email" htmlFor="forgot-email">
        <Input id="forgot-email" name="email" type="email" autoComplete="email" required />
      </Field>
      <Alert error={error} />
      <Button type="submit" className="w-full" loading={busy}>
        Email me a reset link
      </Button>
    </form>
  );
}

export function ResetPasswordForm({ token, signinHref }: { token: string; signinHref: string }) {
  const { submit, busy, error } = useForm<{ ok: true }>("/api/auth/password/reset");
  const [done, setDone] = useState(false);
  if (done)
    return (
      <p role="status" className="text-sm text-stone-700" data-testid="reset-done">
        Your password is changed and you&apos;ve been signed out everywhere.{" "}
        <Link href={signinHref} className="font-medium text-brand-700 hover:underline">
          Sign in
        </Link>
      </p>
    );
  return (
    <form method="post"
      onSubmit={async (e) => {
        if (await submit(e, { token })) setDone(true);
      }}
      className="space-y-4"
      noValidate
    >
      <Field label="New password" htmlFor="reset-password" hint="At least 10 characters.">
        <Input id="reset-password" name="password" type="password" autoComplete="new-password" minLength={10} required />
      </Field>
      <Alert error={error} />
      <Button type="submit" className="w-full" loading={busy}>
        Set new password
      </Button>
    </form>
  );
}
