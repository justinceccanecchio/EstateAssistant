"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";

type Role = "owner" | "admin" | "pricer" | "staff";
const LABELS: Record<Role, string> = { owner: "Owner", admin: "Admin", pricer: "Pricer", staff: "Staff" };

export interface TeamProps {
  me: { userId: string; role: Role };
  members: { user_id: string; name: string; email: string; role: Role }[];
  invites: { id: string; email: string; role: Role; expires_at: string }[];
  seats: { members: number; pending: number; limit: number };
  descriptions: Record<Role, string>;
  planName: string;
}

export function TeamManager({ me, members, invites, seats, descriptions, planName }: TeamProps) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const full = seats.members + seats.pending >= seats.limit;
  const assignable: Role[] = me.role === "owner" ? ["owner", "admin", "pricer", "staff"] : ["pricer", "staff"];

  async function run(key: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(key);
    setError(null);
    try {
      await fn();
      toast(ok);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      {error ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      ) : null}
      <Card>
        <CardHeader title="Invite a team member" description={Number.isFinite(seats.limit) ? `${seats.members + seats.pending} of ${seats.limit} seats used on ${planName} (including pending invites).` : "Invite the people who photograph, price and run your projects."} />
        <form
          className="grid gap-3 p-4 sm:grid-cols-[1fr_12rem_auto] sm:items-end sm:p-5"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const data = Object.fromEntries(new FormData(form).entries());
            setInviteLink(null);
            await run(
              "invite",
              async () => {
                const res = await api<{ delivered: boolean; demoLink: string | null }>("/api/team/invites", { method: "POST", json: data });
                setInviteLink(res.demoLink);
                form.reset();
              },
              "Invite created",
            );
          }}
        >
          <Field label="Email" htmlFor="invite-email">
            <Input id="invite-email" name="email" type="email" required disabled={full} />
          </Field>
          <Field label="Role" htmlFor="invite-role">
            <Select id="invite-role" name="role" defaultValue="staff" disabled={full}>
              {assignable
                .filter((r) => r !== "owner")
                .map((r) => (
                  <option key={r} value={r}>
                    {LABELS[r]}
                  </option>
                ))}
            </Select>
          </Field>
          <Button type="submit" loading={busy === "invite"} disabled={full}>
            Send invite
          </Button>
          {full ? <p className="text-sm text-amber-800 sm:col-span-3">All seats are in use. Remove someone to invite more people.</p> : null}
          {inviteLink ? (
            <p className="rounded-lg bg-violet-50 p-3 text-sm text-violet-900 sm:col-span-3" data-testid="invite-link">
              Local mode (no email provider): share this invite link — <a href={inviteLink} className="break-all font-medium underline">{inviteLink}</a>
            </p>
          ) : null}
        </form>
        <dl className="grid gap-2 border-t border-stone-100 p-4 text-sm sm:grid-cols-2 sm:p-5">
          {(Object.keys(descriptions) as Role[]).map((r) => (
            <div key={r}>
              <dt className="font-medium text-stone-900">{LABELS[r]}</dt>
              <dd className="text-stone-600">{descriptions[r]}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card>
        <CardHeader title={`Members (${members.length})`} />
        <ul className="divide-y divide-stone-100" data-testid="members">
          {members.map((m) => {
            const self = m.user_id === me.userId;
            const locked = (m.role === "owner" && me.role !== "owner") || (me.role === "admin" && m.role === "admin" && !self);
            return (
              <li key={m.user_id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <div className="min-w-0">
                  <p className="truncate font-medium text-stone-900">
                    {m.name} {self ? <span className="text-sm font-normal text-stone-500">(you)</span> : null}
                  </p>
                  <p className="truncate text-sm text-stone-500">{m.email}</p>
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor={`role-${m.user_id}`} className="sr-only">
                    Role for {m.name}
                  </label>
                  <Select
                    id={`role-${m.user_id}`}
                    className="h-9 w-32! text-sm"
                    value={m.role}
                    disabled={locked || busy != null}
                    onChange={(e) => run(`role-${m.user_id}`, () => api(`/api/team/members/${m.user_id}`, { method: "PATCH", json: { role: e.target.value } }), "Role updated")}
                  >
                    {(assignable.includes(m.role) ? assignable : [m.role, ...assignable]).map((r) => (
                      <option key={r} value={r}>
                        {LABELS[r]}
                      </option>
                    ))}
                  </Select>
                  {!self && !locked ? (
                    <Button
                      size="sm"
                      variant="danger"
                      loading={busy === `rm-${m.user_id}`}
                      onClick={() => {
                        if (confirm(`Remove ${m.name} from the team? They'll be signed out of this company.`)) void run(`rm-${m.user_id}`, () => api(`/api/team/members/${m.user_id}`, { method: "DELETE" }), "Removed");
                      }}
                    >
                      Remove
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>

      {invites.length ? (
        <Card>
          <CardHeader title="Pending invites" />
          <ul className="divide-y divide-stone-100">
            {invites.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-2 px-4 py-3 text-sm sm:px-5">
                <span className="min-w-0 truncate">
                  {i.email} · {LABELS[i.role]} · expires {new Date(i.expires_at).toLocaleDateString()}
                </span>
                <Button size="sm" variant="ghost" loading={busy === `inv-${i.id}`} onClick={() => run(`inv-${i.id}`, () => api(`/api/team/invites/${i.id}`, { method: "DELETE" }), "Invite revoked")}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
