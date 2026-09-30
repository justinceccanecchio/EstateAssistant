import Link from "next/link";
import { dates, Empty, Filters, fmtDate, num, PageTitle, Pager, str, Table, Tabs, td, type Search } from "@/components/admin/ui";
import { loadRealScope } from "@/lib/admin/data";
import { inRange, matches, paginate, projectRows } from "@/lib/admin/model";
import { requirePlatformAdmin } from "@/lib/auth/context";

export const metadata = { title: "Admin · Projects" };

const PROGRESS = { "": "Any progress", needs_analysis: "Has unanalyzed items", in_review: "Analyzed, not all approved", complete: "All items approved", failed: "Has failed analyses" } as const;

export default async function AdminProjects({ searchParams }: { searchParams: Promise<Search> }) {
  await requirePlatformAdmin();
  const sp = await searchParams;
  const { from, to } = dates(sp);
  const q = str(sp, "q");
  const company = str(sp, "company");
  const status = str(sp, "status") as keyof typeof PROGRESS;
  const { scope } = await loadRealScope();
  const rows = projectRows(scope).filter(
    (p) =>
      matches(q, p.name, p.company) &&
      (!company || p.companyId === company) &&
      (!from && !to ? true : inRange(p.createdAt, from, to)) &&
      (!status ||
        (status === "needs_analysis" && p.analyzed < p.items) ||
        (status === "in_review" && p.analyzed > 0 && p.approved < p.items) ||
        (status === "complete" && p.items > 0 && p.approved === p.items) ||
        (status === "failed" && p.failed > 0)),
  );
  const page = paginate(rows, num(sp, "page"));
  return (
    <div className="space-y-4">
      <Tabs current="/admin/projects" />
      <PageTitle title="Projects" description="A project is a customer's inventory, not a completed sale. Date filters apply to when the project was created." />
      <Filters action="/admin/projects" values={{ q, from, to }}>
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-stone-600">Business</span>
          <select name="company" defaultValue={company} className="h-10 max-w-48 rounded-lg border border-stone-300 px-2">
            <option value="">All businesses</option>
            {scope.orgs.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-stone-600">Progress</span>
          <select name="status" defaultValue={status} className="h-10 rounded-lg border border-stone-300 px-2">
            {Object.entries(PROGRESS).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </Filters>
      <Pager base="/admin/projects" sp={sp} page={page.page} pages={page.pages} total={page.total} />
      <Table head={["Project", "Business", "Created", "Last updated", "Items", "Analyzed", "Approved", "Failed"]} testId="projects-table" empty={page.rows.length ? null : <Empty>No projects match.</Empty>}>
        {page.rows.map((p) => (
          <tr key={p.id}>
            <td className={td}>
              <Link href={`/admin/projects/${p.id}`} className="font-medium text-brand-700 hover:underline">
                {p.name}
              </Link>
            </td>
            <td className={td}>{p.company}</td>
            <td className={td}>{fmtDate(p.createdAt)}</td>
            <td className={td}>{fmtDate(p.updatedAt)}</td>
            <td className={`${td} tabular-nums`}>{p.items}</td>
            <td className={`${td} tabular-nums`}>{p.analyzed}</td>
            <td className={`${td} tabular-nums`}>{p.approved}</td>
            <td className={`${td} tabular-nums`}>{p.failed || "—"}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
