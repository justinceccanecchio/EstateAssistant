"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { api } from "@/lib/client/api";

function useSubmit(url: string) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>, extra: Record<string, unknown> = {}) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const data = Object.fromEntries(new FormData(e.currentTarget).entries());
    try {
      const res = await api<{ redirect?: string; demoLink?: string | null }>(url, { method: "POST", json: { ...data, ...extra } });
      if (res.redirect) {
        router.push(res.redirect);
        router.refresh();
      }
      return res;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      return null;
    } finally {
      setBusy(false);
    }
  }
  return { submit, busy, error };
}

function FormError({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
      {error}
    </p>
  ) : null;
}

export function SignUpForm() {
  const { submit, busy, error } = useSubmit("/api/auth/signup");
  return (
    <form onSubmit={(e) => submit(e)} className="space-y-4" noValidate>
      <Field label="Company name" htmlFor="company">
        <Input id="company" name="company" autoComplete="organization" required />
      </Field>
      <Field label="Your name" htmlFor="name">
        <Input id="name" name="name" autoComplete="name" required />
      </Field>
      <Field label="Work email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </Field>
      <Field label="Password" htmlFor="password" hint="At least 10 characters.">
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required />
      </Field>
      <FormError error={error} />
      <Button type="submit" className="w-full" loading={busy}>
        Start free trial
      </Button>
    </form>
  );
}

export function SignInForm({ demo }: { demo: boolean }) {
  const pw = useSubmit("/api/auth/signin");
  const magic = useSubmit("/api/auth/magic");
  const demoSubmit = useSubmit("/api/auth/demo");
  const [mode, setMode] = useState<"password" | "magic">("password");
  const [sent, setSent] = useState<{ demoLink: string | null } | null>(null);

  return (
    <div className="space-y-6">
      {mode === "password" ? (
        <form onSubmit={(e) => pw.submit(e)} className="space-y-4" noValidate>
          <Field label="Email" htmlFor="email">
            <Input id="email" name="email" type="email" autoComplete="email" required />
          </Field>
          <Field label="Password" htmlFor="password">
            <Input id="password" name="password" type="password" autoComplete="current-password" required />
          </Field>
          <FormError error={pw.error} />
          <Button type="submit" className="w-full" loading={pw.busy}>
            Sign in
          </Button>
          <button type="button" className="text-sm font-medium text-brand-700 hover:underline" onClick={() => setMode("magic")}>
            Email me a sign-in link instead
          </button>
        </form>
      ) : sent ? (
        <div className="rounded-lg bg-brand-50 p-4 text-sm text-stone-800" role="status">
          <p>If that email has an account, a sign-in link is on its way. It works once and expires in 15 minutes.</p>
          {sent.demoLink ? (
            <p className="mt-2">
              <span className="font-medium">Demo mode (no email provider):</span>{" "}
              <a href={sent.demoLink} className="break-all font-medium text-brand-700 underline">
                open the sign-in link
              </a>
            </p>
          ) : null}
        </div>
      ) : (
        <form
          onSubmit={async (e) => {
            const res = await magic.submit(e);
            if (res) setSent({ demoLink: res.demoLink ?? null });
          }}
          className="space-y-4"
          noValidate
        >
          <Field label="Email" htmlFor="magic-email">
            <Input id="magic-email" name="email" type="email" autoComplete="email" required />
          </Field>
          <FormError error={magic.error} />
          <Button type="submit" className="w-full" loading={magic.busy}>
            Email me a link
          </Button>
          <button type="button" className="text-sm font-medium text-brand-700 hover:underline" onClick={() => setMode("password")}>
            Use a password instead
          </button>
        </form>
      )}
      {demo ? (
        <form onSubmit={(e) => demoSubmit.submit(e)} className="rounded-xl border border-dashed border-violet-300 bg-violet-50/60 p-4">
          <p className="text-sm font-semibold text-violet-900">Local demo mode</p>
          <p className="mt-1 text-sm text-violet-900/80">Explore the sample company, Heritage Estate Services, with demo data.</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label htmlFor="demo-role" className="sr-only">
              Demo role
            </label>
            <Select id="demo-role" name="role" className="h-9 w-auto! text-sm" defaultValue="owner">
              <option value="owner">as the owner</option>
              <option value="pricer">as a pricer</option>
              <option value="staff">as staff</option>
            </Select>
            <Button type="submit" size="sm" variant="secondary" loading={demoSubmit.busy}>
              Try the demo company
            </Button>
          </div>
          <FormError error={demoSubmit.error} />
        </form>
      ) : null}
    </div>
  );
}

export function MagicConsume({ token }: { token: string }) {
  const { submit, busy, error } = useSubmit("/api/auth/magic/consume");
  return (
    <form onSubmit={(e) => submit(e, { token })} className="space-y-4">
      <FormError error={error} />
      <Button type="submit" className="w-full" loading={busy}>
        Sign in to EstateAssistant
      </Button>
      {error ? (
        <Link href="/signin" className="block text-center text-sm font-medium text-brand-700 hover:underline">
          Request a new link
        </Link>
      ) : null}
    </form>
  );
}

export function AcceptInviteForm({ token, email, signedInAs }: { token: string; email: string; signedInAs: string | null }) {
  const { submit, busy, error } = useSubmit("/api/auth/invite");
  const sameUser = signedInAs === email;
  return (
    <form onSubmit={(e) => submit(e, { token })} className="space-y-4" noValidate>
      {sameUser ? (
        <p className="text-sm text-stone-600">You&apos;re signed in as {email}.</p>
      ) : (
        <>
          <Field label="Email" htmlFor="invite-email">
            <Input id="invite-email" value={email} readOnly disabled />
          </Field>
          <Field label="Your name" htmlFor="name">
            <Input id="name" name="name" autoComplete="name" required />
          </Field>
          <Field label="Choose a password" htmlFor="password" hint="At least 10 characters. Already have an account? Sign in first, then open this link again.">
            <Input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required />
          </Field>
        </>
      )}
      <FormError error={error} />
      <Button type="submit" className="w-full" loading={busy}>
        Join the team
      </Button>
    </form>
  );
}

export function DemoRequestForm() {
  const [done, setDone] = useState(false);
  const { submit, busy, error } = useSubmit("/api/demo-requests");
  if (done)
    return (
      <p role="status" className="rounded-lg bg-brand-50 p-4 text-stone-800">
        Thanks—we&apos;ll be in touch within one business day to set up a time.
      </p>
    );
  return (
    <form
      onSubmit={async (e) => {
        if (await submit(e)) setDone(true);
      }}
      className="grid gap-4 sm:grid-cols-2"
      noValidate
    >
      <Field label="Name" htmlFor="name">
        <Input id="name" name="name" autoComplete="name" required />
      </Field>
      <Field label="Work email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </Field>
      <Field label="Company" htmlFor="company">
        <Input id="company" name="company" autoComplete="organization" required />
      </Field>
      <Field label="Phone (optional)" htmlFor="phone">
        <Input id="phone" name="phone" type="tel" autoComplete="tel" />
      </Field>
      <Field label="Sales per year" htmlFor="sales_per_year" className="sm:col-span-2">
        <Select id="sales_per_year" name="sales_per_year" defaultValue="">
          <option value="">Choose one</option>
          <option>Fewer than 12</option>
          <option>12–40</option>
          <option>40–100</option>
          <option>More than 100</option>
        </Select>
      </Field>
      <Field label="Anything we should know? (optional)" htmlFor="message" className="sm:col-span-2">
        <Textarea id="message" name="message" />
      </Field>
      <div className="sm:col-span-2">
        <FormError error={error} />
        <Button type="submit" loading={busy} className="mt-2">
          Request a demo
        </Button>
      </div>
    </form>
  );
}

export function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-md px-4 py-12 sm:py-16">
      <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">{title}</h1>
        {subtitle ? <p className="mt-1 text-sm text-stone-600">{subtitle}</p> : null}
        <div className="mt-6">{children}</div>
      </div>
      {footer ? <div className="mt-4 text-center text-sm text-stone-600">{footer}</div> : null}
    </div>
  );
}
