import Link from "next/link";
import { dates, Empty, Filters, fmtDate, fmtDateTime, num, PageTitle, Pager, str, Table, Tabs, td, type Search } from "@/components/admin/ui";
import { loadRealScope } from "@/lib/admin/data";
import { businessRows, inRange, matches, paginate } from "@/lib/admin/model";
import { requirePlatformAdmin } from "@/lib/auth/context";

export const metadata = { title: "Admin · Businesses" };

export default async function AdminBusinesses({ searchParams }: { searchParams: Promise<Search> }) {
  await requirePlatformAdmin();
  const sp = await searchParams;
  const { from, to } = dates(sp);
  const q = str(sp, "q");
  const { input, scope } = await loadRealScope();
  const rows = businessRows(scope, input).filter((b) => matches(q, b.name, b.ownerEmail) && (!from && !to ? true : inRange(b.createdAt, from, to)));
  const page = paginate(rows, num(sp, "page"));
  return (
    <div className="space-y-4">
      <Tabs current="/admin/businesses" />
      <PageTitle title="Businesses" description="Real customer companies. Signup date filters apply to when the business was created." />
      <Filters action="/admin/businesses" values={{ q, from, to }} />
      <Pager base="/admin/businesses" sp={sp} page={page.page} pages={page.pages} total={page.total} />
      <Table head={["Business", "Owner email", "Signed up", "Team", "Projects", "Items", "Latest activity"]} testId="businesses-table" empty={page.rows.length ? null : <Empty>{rows.length ? "" : "No businesses match."}</Empty>}>
        {page.rows.map((b) => (
          <tr key={b.id}>
            <td className={td}>
              <Link href={`/admin/businesses/${b.id}`} className="font-medium text-brand-700 hover:underline">
                {b.name}
              </Link>
            </td>
            <td className={td}>{b.ownerEmail ?? "—"}</td>
            <td className={td}>{fmtDate(b.createdAt)}</td>
            <td className={`${td} tabular-nums`}>{b.members}</td>
            <td className={`${td} tabular-nums`}>{b.projects}</td>
            <td className={`${td} tabular-nums`}>{b.items.toLocaleString()}</td>
            <td className={td}>{b.latestActivity ? fmtDateTime(b.latestActivity) : "None recorded"}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
