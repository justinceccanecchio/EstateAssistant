import Link from "next/link";
import { ArrowLeft, FileDown } from "lucide-react";
import { PrintButton } from "@/components/estimates/print-button";
import { ButtonLink } from "@/components/ui/button";
import { requirePageContext } from "@/lib/auth/context";
import { ESTIMATE_DISCLAIMER, methodologyText } from "@/lib/estimate-copy";
import { formatDateRange, formatMoney, saleLocation } from "@/lib/format";
import { photoUrl } from "@/lib/photo-url";
import { saleEstimate } from "@/lib/services/estimates";

export const dynamic = "force-dynamic";
export const metadata = { title: "Client estimate" };

export default async function EstimateReportPage({ params }: { params: Promise<{ saleId: string }> }) {
  const { saleId } = await params;
  const ctx = await requirePageContext("estimates");
  const { sale, company, result: r, highlights } = await saleEstimate(ctx, saleId);
  const intro = sale.report_settings?.intro ?? company.settings.report_intro ?? null;

  return (
    <div className="print-plain mx-auto max-w-4xl">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <Link href={`/sales/${sale.id}/estimate`} className="inline-flex min-h-10 items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
          <ArrowLeft className="size-4" aria-hidden /> Estimate
        </Link>
        <div className="flex gap-2">
          <ButtonLink href={`/api/sales/${sale.id}/estimate/pdf`} prefetch={false} variant="secondary" icon={<FileDown className="size-4" aria-hidden />}>
            Download PDF
          </ButtonLink>
          <PrintButton saleId={sale.id} />
        </div>
      </div>
      <article className="mt-4 rounded-xl bg-white p-6 shadow-sm ring-1 ring-stone-200 print:p-0 print:shadow-none print:ring-0 sm:p-10" data-testid="client-report">
        <header className="border-b border-stone-200 pb-5">
          <p className="text-sm font-semibold text-brand-700">{company.name}</p>
          <h1 className="mt-1 text-2xl font-semibold text-stone-900">Estate sale estimate{sale.client_name ? ` for ${sale.client_name}` : ""}</h1>
          <p className="mt-1 text-sm text-stone-600">{[sale.name, formatDateRange(sale.start_date, sale.end_date), saleLocation(sale)].filter(Boolean).join(" · ")}</p>
          {sale.is_demo ? <p className="mt-1 text-sm font-medium text-violet-700">DEMO DATA — sample figures.</p> : null}
          {intro ? <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-stone-700">{intro}</p> : null}
        </header>

        <section className="mt-6 grid gap-3 sm:grid-cols-3">
          {(["low", "expected", "high"] as const).map((k) => (
            <div key={k} className={k === "expected" ? "rounded-lg bg-brand-50 p-4" : "rounded-lg bg-stone-50 p-4"}>
              <p className="text-xs font-medium uppercase tracking-wide text-stone-500">{k === "expected" ? "Most likely" : k === "low" ? "Conservative" : "Strong sale"}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{formatMoney(r.gross[k])}</p>
              <p className="mt-1 text-sm text-stone-600">
                You receive about <span className="font-semibold tabular-nums">{formatMoney(r.net[k])}</span>
              </p>
            </div>
          ))}
        </section>
        <p className="mt-3 text-xs text-stone-500">
          After our {r.commissionPct}% commission{r.fees ? ` and ${formatMoney(r.fees)} in fees` : ""}.
        </p>

        <section className="mt-8">
          <h2 className="text-base font-semibold text-stone-900">How the sale is expected to go</h2>
          <table className="mt-2 w-full text-sm">
            <tbody className="divide-y divide-stone-100">
              {r.byDay.map((d) => (
                <tr key={d.day}>
                  <td className="py-2">Day {d.day}</td>
                  <td className="py-2 text-stone-600">{d.discount ? `${Math.round(d.discount * 100)}% off` : "Full price"}</td>
                  <td className="py-2 text-right tabular-nums">{formatMoney(d.gross)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {highlights.length ? (
          <section className="mt-8">
            <h2 className="text-base font-semibold text-stone-900">Notable items</h2>
            <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {highlights.slice(0, 8).map((h) => (
                <li key={h.item.id} className="break-inside-avoid">
                  {h.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={photoUrl(h.photo, "thumb")} alt="" className="aspect-square w-full rounded-lg object-cover" />
                  ) : (
                    <div className="aspect-square w-full rounded-lg bg-stone-100" />
                  )}
                  <p className="mt-1 line-clamp-2 text-sm font-medium">{h.item.title ?? h.item.quick_label}</p>
                  <p className="text-sm tabular-nums text-stone-600">{formatMoney(h.price)}</p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="mt-8 text-sm leading-relaxed text-stone-700">
          <h2 className="text-base font-semibold text-stone-900">How we estimated this</h2>
          <p className="mt-2">{methodologyText(r, sale.report_settings?.methodology ?? company.settings.report_methodology)}</p>
          {r.unpriced ? <p className="mt-2">{r.unpriced.toLocaleString()} items weren&apos;t priced yet and aren&apos;t included.</p> : null}
          {r.rough.entries ? <p className="mt-2">Includes rough counts for areas not yet itemized (about {r.rough.things.toLocaleString()} items), which widens the range.</p> : null}
          <p className="mt-4 text-xs text-stone-500">{ESTIMATE_DISCLAIMER}</p>
        </section>
      </article>
    </div>
  );
}
