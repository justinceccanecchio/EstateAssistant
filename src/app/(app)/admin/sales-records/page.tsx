import { dates, Empty, fmtDateTime, num, PageTitle, Pager, StatCard, str, Table, Tabs, td, usd, type Search } from "@/components/admin/ui";
import { loadRealScope } from "@/lib/admin/data";
import { inRange, paginate } from "@/lib/admin/model";
import { requirePlatformAdmin } from "@/lib/auth/context";
import { itemNumber } from "@/lib/format";

export const metadata = { title: "Admin · Recorded sales" };

export default async function AdminSalesRecords({ searchParams }: { searchParams: Promise<Search> }) {
  await requirePlatformAdmin();
  const sp = await searchParams;
  const { from, to } = dates(sp);
  const company = str(sp, "company");
  const { scope } = await loadRealScope();
  const orgName = new Map(scope.orgs.map((w) => [w.id, w.name]));
  const sale = new Map(scope.sales.map((s) => [s.id, s]));
  const item = new Map(scope.items.map((i) => [i.id, i]));
  const rows = scope.itemSales
    .filter((r) => (!company || r.org_id === company) && (!from && !to ? true : inRange(r.sold_at, from, to)))
    .sort((a, b) => (a.sold_at < b.sold_at ? 1 : -1));
  const total = Math.round(rows.reduce((s, r) => s + r.sold_price, 0) * 100) / 100;
  const page = paginate(rows, num(sp, "page"));
  return (
    <div className="space-y-4">
      <Tabs current="/admin/sales-records" />
      <PageTitle
        title="Customer-recorded sales"
        description="Items customers marked as sold during their own estate sales. These are the customers' transactions — not EstateAssistant revenue, and not verified payments. Voided sales are excluded."
      />
      <form method="get" action="/admin/sales-records" className="flex flex-wrap items-end gap-2 rounded-xl border border-stone-200 bg-white p-3" role="search">
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-stone-600">Business</span>
          <select name="company" defaultValue={company} className="h-10 max-w-56 rounded-lg border border-stone-300 px-2">
            <option value="">All businesses</option>
            {scope.orgs.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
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
      <section className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <StatCard label="Recorded sales" value={rows.length} />
        <StatCard label="Amount customers recorded" value={usd(total)} hint="Customer-entered, unverified" testId="recorded-total" />
      </section>
      <Pager base="/admin/sales-records" sp={sp} page={page.page} pages={page.pages} total={page.total} />
      <Table head={["Recorded", "Business", "Project", "Item", "Qty", "Amount"]} empty={page.rows.length ? null : <Empty>No customer-recorded sales{from || to || company ? " match these filters" : " yet"}.</Empty>}>
        {page.rows.map((r) => {
          const it = item.get(r.item_id);
          return (
            <tr key={r.id}>
              <td className={td}>{fmtDateTime(r.sold_at)}</td>
              <td className={td}>{orgName.get(r.org_id)}</td>
              <td className={td}>{sale.get(r.sale_id)?.name}</td>
              <td className={td}>{it ? `#${itemNumber(it.item_number)} ${it.title ?? it.quick_label ?? ""}` : "—"}</td>
              <td className={`${td} tabular-nums`}>{r.quantity}</td>
              <td className={`${td} tabular-nums`}>{usd(r.sold_price)}</td>
            </tr>
          );
        })}
      </Table>
    </div>
  );
}
