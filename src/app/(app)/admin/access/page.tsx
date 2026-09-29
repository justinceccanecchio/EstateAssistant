import { GrantAdminForm, RevokeAdminButton } from "@/components/admin/access-controls";
import { dates, Empty, fmtDate, fmtDateTime, num, PageTitle, Pager, str, Table, Tabs, td, type Search } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { listPlatformAdmins, normalizeEmail } from "@/lib/admin/access";
import { inRange, matches, paginate } from "@/lib/admin/model";
import { requirePlatformAdmin } from "@/lib/auth/context";
import { getRepo } from "@/lib/db";
import { canDeliverEmail } from "@/lib/email";

export const metadata = { title: "Admin · Access & audit" };

const ACTIONS: Record<string, string> = {
  grant_admin: "Granted admin access",
  revoke_admin: "Revoked admin access",
  admin_activated: "Admin access activated (email confirmed)",
  view_project: "Viewed a project",
  view_business: "Viewed a business",
};

export default async function AdminAccess({ searchParams }: { searchParams: Promise<Search> }) {
  const ctx = await requirePlatformAdmin();
  const sp = await searchParams;
  const { from, to } = dates(sp);
  const q = str(sp, "q");
  const admins = await listPlatformAdmins();
  const log = (await (await getRepo()).selectRows("admin_audit", { order: { field: "created_at", ascending: false } })).filter(
    (e) => matches(q, e.admin_email, e.action, ACTIONS[e.action], String(e.details?.name ?? ""), e.target_id) && (!from && !to ? true : inRange(e.created_at, from, to)),
  );
  const page = paginate(log, num(sp, "page"));
  const me = normalizeEmail(ctx.email ?? "");
  return (
    <div className="space-y-6">
      <Tabs current="/admin/access" />
      <PageTitle
        title="Access & audit"
        description="Platform-admin access is separate from customer roles. It needs an approved email AND a confirmed address, and it's checked on every page load, so revoking takes effect immediately."
      />
      {!canDeliverEmail() ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="email-not-configured">
          Email isn&apos;t set up on this server, so new administrators can&apos;t confirm their address and will stay pending. Add an email provider (RESEND_API_KEY and EMAIL_FROM) to finish setup.
        </p>
      ) : null}
      <section className="space-y-3 rounded-xl border border-stone-200 bg-white p-4">
        <h2 className="font-semibold text-stone-900">Grant access</h2>
        <GrantAdminForm />
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-stone-900">Administrators</h2>
        <Table head={["Email", "Status", "Granted", "Activated", ""]} testId="admins-table" empty={admins.length ? null : <Empty>No administrators yet.</Empty>}>
          {admins.map((a) => (
            <tr key={a.email}>
              <td className={td}>
                {a.email}
                {a.userName ? <span className="block text-xs text-stone-500">{a.userName}</span> : null}
              </td>
              <td className={td}>
                <Badge tone={a.status === "active" ? "green" : a.status === "pending" ? "amber" : "neutral"}>{a.status === "active" ? "Active" : a.status === "pending" ? "Pending" : "Revoked"}</Badge>
                {a.pendingReason ? <span className="mt-1 block text-xs text-stone-500">{a.pendingReason}</span> : null}
              </td>
              <td className={td}>
                {a.grantedAt ? fmtDate(a.grantedAt) : "—"}
                <span className="block text-xs text-stone-500">by {a.grantedBy}</span>
              </td>
              <td className={td}>{a.revokedAt ? `Revoked ${fmtDate(a.revokedAt)}` : a.activatedAt ? fmtDate(a.activatedAt) : "—"}</td>
              <td className={td}>{a.status !== "revoked" && a.email !== me ? <RevokeAdminButton email={a.email} /> : null}</td>
            </tr>
          ))}
        </Table>
        <p className="text-xs text-stone-500">Also possible from the server: <code>npm run admin -- grant EMAIL</code>, <code>npm run admin -- revoke EMAIL</code>, <code>npm run admin -- list</code>.</p>
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-stone-900">Audit log</h2>
        <form method="get" action="/admin/access" className="flex flex-wrap items-end gap-2 rounded-xl border border-stone-200 bg-white p-3" role="search">
          <label className="min-w-0 flex-1 text-sm">
            <span className="mb-1 block text-xs font-medium text-stone-600">Search</span>
            <input name="q" defaultValue={q} placeholder="Admin, action or record" className="h-10 w-full rounded-lg border border-stone-300 px-3" />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs font-medium text-stone-600">From</span>
            <input type="date" name="from" defaultValue={from} className="h-10 rounded-lg border border-stone-300 px-2" />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs font-medium text-stone-600">To</span>
            <input type="date" name="to" defaultValue={to} className="h-10 rounded-lg border border-stone-300 px-2" />
          </label>
          <button type="submit" className="h-10 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700">
            Apply
          </button>
        </form>
        <Pager base="/admin/access" sp={sp} page={page.page} pages={page.pages} total={page.total} />
        <Table head={["When", "Administrator", "Action", "Record"]} testId="audit-table" empty={page.rows.length ? null : <Empty>No audit entries{q || from || to ? " match" : " yet"}.</Empty>}>
          {page.rows.map((e) => (
            <tr key={e.id}>
              <td className={td}>{fmtDateTime(e.created_at)}</td>
              <td className={td}>{e.admin_email}</td>
              <td className={td}>{ACTIONS[e.action] ?? e.action}</td>
              <td className={td}>
                {e.target_type}
                {e.details?.name ? `: ${String(e.details.name)}` : e.target_id ? `: ${e.target_id}` : ""}
              </td>
            </tr>
          ))}
        </Table>
      </section>
    </div>
  );
}
