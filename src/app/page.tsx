import Link from "next/link";
import { CalendarDays, Camera, ChevronRight, ListChecks, Plus, Printer, Settings, Store } from "lucide-react";
import { brand } from "@/config/brand";
import { Logo } from "@/components/layout/app-header";
import { LoadDemoButton } from "@/components/sales/load-demo-button";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { formatDateRange } from "@/lib/format";
import { getDashboard } from "@/lib/queries";

// Home shows live sales, so it renders per request.
export const dynamic = "force-dynamic";

const steps = [
  { icon: Camera, title: "Add photos", text: "Photograph each item. Several photos can belong to one item." },
  { icon: ListChecks, title: "Review items and prices", text: "Check the drafts and suggested prices. You set the final price." },
  { icon: Printer, title: "Print tags", text: "Print price tags and export your inventory." },
];

export default async function HomePage() {
  const { sales } = await getDashboard();
  const recent = [...sales]
    .sort((a, b) => ((b.stats.lastUpdated ?? b.sale.updated_at) > (a.stats.lastUpdated ?? a.sale.updated_at) ? 1 : -1))
    .slice(0, 3);

  return (
    <div className="flex min-h-full flex-col bg-canvas">
      <header className="border-b border-stone-200 bg-white/90">
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between gap-4 px-4 sm:px-6">
          <Logo href="/" />
          <nav aria-label="Main" className="flex items-center gap-1 text-sm">
            <Link href="/dashboard" className="rounded-lg px-3 py-2 font-medium text-stone-700 hover:bg-stone-100">
              Sales
            </Link>
            <Link href="/settings" className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-stone-500 hover:bg-stone-100 hover:text-stone-700">
              <Settings className="size-4" aria-hidden />
              <span className="sr-only sm:not-sr-only">Settings</span>
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6 sm:py-14">
        <section aria-labelledby="home-title">
          <h1 id="home-title" className="text-3xl font-semibold tracking-tight text-stone-900 sm:text-4xl">
            Prepare your next estate sale.
          </h1>
          <p className="mt-3 text-lg leading-relaxed text-stone-600">Organize item photos, review suggested prices, and print your sale tags.</p>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <ButtonLink href="/sales/new" size="lg" icon={<Plus className="size-5" aria-hidden />} className="w-full sm:w-auto">
              New Sale
            </ButtonLink>
            <ButtonLink href="/dashboard" size="lg" variant="ghost" className="w-full sm:w-auto">
              View Sales
            </ButtonLink>
          </div>
        </section>

        <section aria-labelledby="recent-title" className="mt-12">
          <h2 id="recent-title" className="text-sm font-semibold uppercase tracking-wide text-stone-500">
            {recent.length ? "Recent sales" : "Your sales"}
          </h2>
          {recent.length ? (
            <>
              <ul className="mt-3 divide-y divide-stone-100 overflow-hidden rounded-xl border border-stone-200 bg-white" data-testid="recent-sales">
                {recent.map(({ sale, stats }) => (
                  <li key={sale.id}>
                    <Link href={`/sales/${sale.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-stone-50">
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-semibold text-stone-900">{sale.name}</span>
                          {sale.is_demo ? <Badge tone="violet">Demo data</Badge> : null}
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-stone-600">
                          {sale.start_date || sale.end_date ? (
                            <span className="inline-flex items-center gap-1">
                              <CalendarDays className="size-3.5 text-stone-400" aria-hidden />
                              {formatDateRange(sale.start_date, sale.end_date)}
                            </span>
                          ) : null}
                          <span>
                            {stats.total} item{stats.total === 1 ? "" : "s"}
                            {stats.needsReview ? ` · ${stats.needsReview} to review` : ""}
                          </span>
                        </p>
                      </div>
                      <ChevronRight className="size-5 shrink-0 text-stone-400" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
              {sales.length > recent.length ? (
                <Link href="/dashboard" className="mt-3 inline-flex min-h-10 items-center text-sm font-medium text-brand-700 hover:underline">
                  See all {sales.length} sales
                </Link>
              ) : null}
            </>
          ) : (
            <div className="mt-3 flex flex-col items-center rounded-xl border border-dashed border-stone-300 bg-white/60 px-6 py-10 text-center" data-testid="home-empty">
              <div className="rounded-full bg-brand-50 p-3 text-brand-600">
                <Store className="size-6" aria-hidden />
              </div>
              <p className="mt-3 font-semibold text-stone-900">No sales yet</p>
              <p className="mt-1 max-w-sm text-sm text-stone-600">Create your first sale, then start photographing items. Or open the sample sale to look around — it&apos;s clearly marked as demo data.</p>
              <div className="mt-5 flex flex-col gap-2 sm:flex-row">
                <ButtonLink href="/sales/new">Create your first sale</ButtonLink>
                <LoadDemoButton label="Open sample sale" />
              </div>
            </div>
          )}
        </section>

        <section aria-labelledby="how-title" className="mt-12">
          <h2 id="how-title" className="text-sm font-semibold uppercase tracking-wide text-stone-500">
            How it works
          </h2>
          <ol className="mt-3 grid gap-3 sm:grid-cols-3">
            {steps.map((s, i) => (
              <li key={s.title} className="flex gap-3 rounded-xl border border-stone-200 bg-white p-4 sm:flex-col">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-600 text-sm font-semibold text-white" aria-hidden>
                  {i + 1}
                </span>
                <div>
                  <h3 className="flex items-center gap-1.5 font-semibold text-stone-900">
                    <s.icon className="size-4 text-brand-600" aria-hidden />
                    {s.title}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-stone-600">{s.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="mx-auto w-full max-w-3xl px-4 pb-8 text-xs text-stone-500 sm:px-6">{brand.disclaimer}</footer>
    </div>
  );
}
