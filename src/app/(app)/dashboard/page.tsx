import Link from "next/link";
import { CalendarDays, ChevronRight, MapPin, Plus, Store } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Card, Stat } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { formatDateRange, formatMoney, formatRelative, saleLocation } from "@/lib/format";
import { getDashboard } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sales" };

export default async function DashboardPage() {
  const { sales, sampleSales, totals, isDemoCompany } = await getDashboard();

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Sales</h1>
          <p className="mt-1 text-sm text-stone-600">{isDemoCompany ? "Sample sales in the demo company. None of this is real business activity." : "Your estate sales and what needs attention."}</p>
        </div>
        <ButtonLink href="/sales/new" size="lg" icon={<Plus className="size-5" aria-hidden />}>
          New Sale
        </ButtonLink>
      </div>

      <section aria-label={isDemoCompany ? "Sample totals" : "Summary"} className="space-y-2">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="dashboard-totals">
          <Stat label={isDemoCompany ? "Sample sales" : "Sales"} value={<span data-testid="total-sales">{totals.sales}</span>} hint={totals.sales ? `${totals.activeSales} active` : undefined} />
          <Stat label="Items" value={<span data-testid="total-items">{totals.items.toLocaleString()}</span>} hint={totals.needsReview ? `${totals.needsReview.toLocaleString()} to review` : undefined} />
          <Stat label="Priced inventory" value={<span data-testid="total-priced">{formatMoney(totals.pricedInventory)}</span>} hint="Approved tag prices — not money collected" />
          <Stat label="Sold revenue" value={<span data-testid="total-sold">{formatMoney(totals.soldRevenue)}</span>} hint={totals.soldTransactions ? `${totals.soldTransactions} recorded sale${totals.soldTransactions === 1 ? "" : "s"}` : "Recorded sale-day sales"} />
        </div>
        <p className="text-xs text-stone-500">Estimated proceeds for a sale are on its Estimate page. Only recorded sales count as sold revenue.</p>
      </section>

      {sales.length === 0 ? (
        <EmptyState
          icon={<Store className="size-6" aria-hidden />}
          title="No sales yet"
          action={
            <div className="flex flex-col items-center gap-3">
              <ButtonLink href="/sales/new" size="lg" icon={<Plus className="size-5" aria-hidden />}>
                Create your first sale
              </ButtonLink>
              <Link href="/demo-company" className="text-sm font-medium text-brand-700 hover:underline">
                Or look around the demo company first
              </Link>
            </div>
          }
        >
          Create a sale for the house you&apos;re working, then start photographing items.
        </EmptyState>
      ) : (
        <section aria-labelledby="sales-heading">
          <h2 id="sales-heading" className="sr-only">
            All sales
          </h2>
          <ul className="grid grid-cols-1 gap-3">
            {sales.map(({ sale, stats }) => (
              <li key={sale.id} className="min-w-0">
                <Link href={`/sales/${sale.id}`} className="group block">
                  <Card className="p-4 transition-shadow group-hover:shadow-md sm:p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-lg font-semibold text-stone-900">{sale.name}</h3>
                          {sale.is_demo ? <Badge tone="violet">Demo data</Badge> : null}
                          {sale.status !== "active" ? <Badge>{sale.status}</Badge> : null}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-stone-600">
                          <span className="inline-flex items-center gap-1.5">
                            <CalendarDays className="size-4 text-stone-400" aria-hidden />
                            {formatDateRange(sale.start_date, sale.end_date)}
                          </span>
                          {saleLocation(sale) ? (
                            <span className="inline-flex items-center gap-1.5">
                              <MapPin className="size-4 text-stone-400" aria-hidden />
                              {saleLocation(sale)}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <ChevronRight className="mt-1 size-5 shrink-0 text-stone-400 group-hover:text-stone-700" aria-hidden />
                    </div>
                    <dl className="mt-4 grid grid-cols-2 gap-2 text-sm min-[400px]:grid-cols-3 lg:grid-cols-6">
                      <Metric label="Items" value={stats.total} />
                      <Metric label="Drafts" value={stats.draft + stats.analyzing} />
                      <Metric label="Needs review" value={stats.needsReview} highlight={stats.needsReview > 0} />
                      <Metric label="Approved" value={stats.approved} />
                      <Metric label="Priced value" value={formatMoney(stats.approvedValue)} />
                      <Metric label="Updated" value={formatRelative(stats.lastUpdated && stats.lastUpdated > sale.updated_at ? stats.lastUpdated : sale.updated_at)} small />
                    </dl>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {sampleSales.length ? (
        <section aria-labelledby="sample-heading" className="rounded-xl border border-dashed border-violet-300 bg-violet-50/40 p-4">
          <h2 id="sample-heading" className="text-sm font-semibold text-violet-900">
            Sample sales — not counted in your totals
          </h2>
          <p className="mt-1 text-xs text-violet-900/80">Loaded as examples in an earlier version. They stay here for reference but never count as your business activity.</p>
          <ul className="mt-2 space-y-1 text-sm">
            {sampleSales.map(({ sale, stats }) => (
              <li key={sale.id}>
                <Link href={`/sales/${sale.id}`} className="font-medium text-violet-900 hover:underline">
                  {sale.name}
                </Link>{" "}
                <span className="text-violet-900/70">· {stats.total} sample items</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function Metric({ label, value, highlight, small }: { label: string; value: React.ReactNode; highlight?: boolean; small?: boolean }) {
  return (
    <div className="min-w-0 rounded-lg bg-stone-50 px-2.5 py-2">
      <dt className="truncate text-xs text-stone-500">{label}</dt>
      <dd className={`${small ? "text-sm" : "text-base"} truncate font-semibold tabular-nums ${highlight ? "text-amber-700" : "text-stone-900"}`}>{value}</dd>
    </div>
  );
}
