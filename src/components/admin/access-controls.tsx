"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { api } from "@/lib/client/api";

export function GrantAdminForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const email = String(new FormData(form).get("email") ?? "");
        setBusy(true);
        setMessage(null);
        try {
          const r = await api<{ status: string; emailed: boolean; emailConfigured: boolean }>("/api/admin/access", { method: "POST", json: { email } });
          setMessage({
            tone: "ok",
            text:
              r.status === "active"
                ? `${email} now has admin access (their email was already confirmed).`
                : r.emailed
                  ? `Access is pending: we emailed ${email} a link to confirm their address.`
                  : r.emailConfigured
                    ? `Access is pending until ${email} confirms their email.`
                    : `Access is pending. Email isn't set up on this server, so ${email} can't confirm their address yet.`,
          });
          form.reset();
          router.refresh();
        } catch (err) {
          setMessage({ tone: "error", text: err instanceof Error ? err.message : "Couldn't grant access." });
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="min-w-0 flex-1 text-sm">
        <span className="mb-1 block text-xs font-medium text-stone-600">Email address</span>
        <Input name="email" type="email" required placeholder="name@example.com" className="h-10" />
      </label>
      <Button type="submit" loading={busy} data-testid="grant-admin">
        Grant admin access
      </Button>
      {message ? (
        <p role={message.tone === "error" ? "alert" : "status"} className={`w-full text-sm ${message.tone === "error" ? "text-red-700" : "text-emerald-800"}`}>
          {message.text}
        </p>
      ) : null}
    </form>
  );
}

export function RevokeAdminButton({ email }: { email: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span>
      <Button
        size="sm"
        variant="danger"
        loading={busy}
        onClick={async () => {
          if (!confirm(`Remove admin access for ${email}? It ends on their next page load, even if they're signed in.`)) return;
          setBusy(true);
          setError(null);
          try {
            await api("/api/admin/access", { method: "DELETE", json: { email } });
            router.refresh();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Couldn't remove access.");
          } finally {
            setBusy(false);
          }
        }}
      >
        Revoke
      </Button>
      {error ? (
        <span role="alert" className="ml-2 text-xs text-red-700">
          {error}
        </span>
      ) : null}
    </span>
  );
}
