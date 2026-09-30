import Link from "next/link";
import { notFound } from "next/navigation";
import { fmtDate, fmtDateTime, PageTitle, StatCard, Table, Tabs, td, usd } from "@/components/admin/ui";
import { audit } from "@/lib/admin/access";
import { loadRealScope } from "@/lib/admin/data";
import { analysisStats, projectRows } from "@/lib/admin/model";
import { requirePlatformAdmin } from "@/lib/auth/context";
import { ROLE_LABELS } from "@/lib/auth/permissions";

export const metadata = { title: "Admin · Business" };

export default async function AdminBusiness({ params }: { params: Promise<{ companyId: string }> }) {
  const ctx = await requirePlatformAdmin();
  const { companyId } = await params;
  const { input, scope } = await loadRealScope();
  const company = scope.orgs.find((w) => w.id === companyId);
  if (!company) notFound(); // demo companies aren't shown
  await audit({ userId: ctx.userId, email: ctx.email ?? "" }, "view_business", "company", company.id, { name: company.name });
  const users = new Map(input.users.map((u) => [u.id, u]));
  const members = scope.memberships.filter((m) => m.org_id === company.id);
  const projects = projectRows(scope).filter((p) => p.companyId === company.id);
  const ai = analysisStats(scope, { org: company.id, orgOf: (id) => scope.itemToOrg.get(id) });
  return (
    <div className="space-y-6">
      <Tabs current="/admin/businesses" />
      <Link href="/admin/businesses" className="text-sm text-stone-600 hover:underline">
        ← Businesses
      </Link>
      <PageTitle title={company.name} description={`Signed up ${fmtDate(company.created_at)}. Read-only support view; this visit is recorded in the audit log.`} />
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Team members" value={members.length} />
        <StatCard label="Projects" value={projects.length} />
        <StatCard label="Items analyzed" value={ai.analyzedItems} hint={`${ai.failedRuns} failed · ${ai.pending} waiting`} />
        <StatCard label="AI cost (estimated)" value={usd(ai.estimatedCostUsd)} />
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-stone-900">Users</h2>
        <Table head={["Name", "Email", "Role", "Signed up", "Last sign-in"]}>
          {members.map((m) => {
            const u = users.get(m.user_id);
            return (
              <tr key={m.id}>
                <td className={td}>{u?.name ?? "—"}</td>
                <td className={td}>{u?.email ?? "—"}</td>
                <td className={td}>{ROLE_LABELS[m.role]}</td>
                <td className={td}>{fmtDate(u?.created_at)}</td>
                <td className={td}>{u?.last_login_at ? fmtDateTime(u.last_login_at) : "Never"}</td>
              </tr>
            );
          })}
        </Table>
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-stone-900">Projects</h2>
        <Table head={["Project", "Created", "Last updated", "Items", "Analyzed", "Approved"]} empty={projects.length ? null : <p className="px-4 py-6 text-center text-sm text-stone-500">No projects yet.</p>}>
          {projects.map((p) => (
            <tr key={p.id}>
              <td className={td}>
                <Link href={`/admin/projects/${p.id}`} className="font-medium text-brand-700 hover:underline">
                  {p.name}
                </Link>
              </td>
              <td className={td}>{fmtDate(p.createdAt)}</td>
              <td className={td}>{fmtDate(p.updatedAt)}</td>
              <td className={`${td} tabular-nums`}>{p.items}</td>
              <td className={`${td} tabular-nums`}>{p.analyzed}</td>
              <td className={`${td} tabular-nums`}>{p.approved}</td>
            </tr>
          ))}
        </Table>
      </section>
    </div>
  );
}
