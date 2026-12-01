import Link from "next/link";
import { dates, Empty, Filters, fmtDate, fmtDateTime, num, PageTitle, Pager, str, Table, Tabs, td, type Search } from "@/components/admin/ui";
import { loadRealScope } from "@/lib/admin/data";
import { ACTIVE_DEFINITION, inRange, matches, paginate, userRows } from "@/lib/admin/model";
import { requirePlatformAdmin } from "@/lib/auth/context";
import { ROLE_LABELS } from "@/lib/auth/permissions";

export const metadata = { title: "Admin · Users" };

export default async function AdminUsers({ searchParams }: { searchParams: Promise<Search> }) {
  await requirePlatformAdmin();
  const sp = await searchParams;
  const { from, to } = dates(sp);
  const q = str(sp, "q");
  const activeOnly = str(sp, "active") === "1";
  const { scope } = await loadRealScope();
  const all = userRows(scope);
  const rows = all.filter((u) => matches(q, u.name, u.email, ...u.companies.map((c) => c.name)) && (!from && !to ? true : inRange(u.createdAt, from, to)) && (!activeOnly || u.active));
  const page = paginate(rows, num(sp, "page"));
  return (
    <div className="space-y-4">
      <Tabs current="/admin/users" />
      <PageTitle
        title="Users"
        description={
          <>
            {all.length} registered · {all.filter((u) => u.active).length} active. <strong>Active</strong> = {ACTIVE_DEFINITION} Nobody is shown as &ldquo;online&rdquo;; that isn&apos;t tracked.
          </>
        }
      />
      <Filters action="/admin/users" values={{ q, from, to }}>
        <label className="flex h-10 items-center gap-2 text-sm">
          <input type="checkbox" name="active" value="1" defaultChecked={activeOnly} className="size-4 accent-brand-600" /> Active only
        </label>
      </Filters>
      <Pager base="/admin/users" sp={sp} page={page.page} pages={page.pages} total={page.total} />
      <Table head={["Name", "Email", "Companies & roles", "Signed up", "Last sign-in", "Status"]} testId="users-table" empty={page.rows.length ? null : <Empty>No users match.</Empty>}>
        {page.rows.map((u) => (
          <tr key={u.id}>
            <td className={td}>{u.name}</td>
            <td className={td}>
              {u.email}
              {u.emailVerified ? null : <span className="ml-1 text-xs text-stone-500">{u.googleSignIn ? "(verified by Google; no emailed confirmation)" : "(email not confirmed)"}</span>}
            </td>
            <td className={td}>
              {u.companies.map((c) => (
                <span key={c.id} className="block">
                  <Link href={`/admin/businesses/${c.id}`} className="text-brand-700 hover:underline">
                    {c.name}
                  </Link>{" "}
                  <span className="text-stone-500">· {ROLE_LABELS[c.role]}</span>
                </span>
              ))}
            </td>
            <td className={td}>{fmtDate(u.createdAt)}</td>
            <td className={td}>{u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : "Never"}</td>
            <td className={td}>{u.active ? "Active" : "Registered"}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
