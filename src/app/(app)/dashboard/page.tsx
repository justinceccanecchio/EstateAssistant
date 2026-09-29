import Link from "next/link";
import { CalendarDays, ChevronRight, MapPin, Plus, Store } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Card, Stat } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { LoadDemoButton } from "@/components/sales/load-demo-button";
import { formatDateRange, formatMoney, formatRelative, saleLocation } from "@/lib/format";
import { getDashboard } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sales" };

export default async function DashboardPage() {
  const { sales, totals, activeSales } = await getDashboard();

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Sales</h1>
          <p className="mt-1 text-sm text-stone-600">Your estate sales and what needs attention.</p>
        </div>
        <ButtonLink href="/sales/new" size="lg" icon={<Plus className="size-5" aria-hidden />}>
          New Sale
        </ButtonLink>
      </div>

      <section aria-label="Summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Active sales" value={activeSales} />
        <Stat label="Items cataloged" value={totals.total} />
        <Stat label="Needs review" value={totals.needsReview} hint={totals.analyzing ? `${totals.analyzing} analyzing` : undefined} />
        <Stat label="Approved value" value={formatMoney(totals.approvedValue)} hint={`${totals.approved} approved item${totals.approved === 1 ? "" : "s"}`} />
      </section>

      {sales.length === 0 ? (
        <EmptyState
          icon={<Store className="size-6" aria-hidden />}
          title="No sales yet"
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <ButtonLink href="/sales/new" size="lg">
                Start a Sale
              </ButtonLink>
              <LoadDemoButton />
            </div>
          }
        >
          Create a sale for the house you&apos;re working, then start photographing items. Or load the demo sale to look around first.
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
                      <Metric label="Approved value" value={formatMoney(stats.approvedValue)} />
                      <Metric label="Updated" value={formatRelative(stats.lastUpdated && stats.lastUpdated > sale.updated_at ? stats.lastUpdated : sale.updated_at)} small />
                    </dl>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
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
