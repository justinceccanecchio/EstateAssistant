import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { brand } from "@/config/brand";
import { ReportToolbar } from "@/components/sales/report-toolbar";
import { EvidenceMeter } from "@/components/status-badge";
import { getRepo } from "@/lib/db";
import { CONDITION_LABELS, formatDateRange, formatMoney, formatRange, itemNumber, saleLocation } from "@/lib/format";
import { photoUrl } from "@/lib/photo-url";
import { primaryPhotos, requireSale } from "@/lib/queries";
import { STATUS_LABELS } from "@/lib/status";
import { currentPricingWarnings } from "@/lib/pricing/engine";
import { isPricingStale } from "@/lib/pricing/fingerprint";
import type { Comparable } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Report" };

export default async function ReportPage({ params, searchParams }: PageProps<"/sales/[saleId]/report">) {
  const { saleId } = await params;
  const sp = await searchParams;
  const evidence = sp.type === "evidence";
  const notes = sp.notes === "1";
  const showRoom = sp.room === "1";
  const sale = await requireSale(saleId);
  const repo = await getRepo();
  const [items, photos, comps] = await Promise.all([repo.listItems(sale.id), repo.listSalePhotos(sale.id), repo.listSaleComparables(sale.id)]);
  const primary = primaryPhotos(photos);
  const approved = items.filter((i) => i.status === "approved" && i.approved_price != null);
  const total = approved.reduce((s, i) => s + (i.approved_price ?? 0), 0);
  const listed = evidence ? items : approved;
  const compsByItem = new Map<string, Comparable[]>();
  for (const c of comps) compsByItem.set(c.item_id, [...(compsByItem.get(c.item_id) ?? []), c]);

  return (
    <div className="print-plain mx-auto max-w-4xl">
      <div className="no-print">
        <Link href={`/sales/${sale.id}/export`} className="mb-3 inline-flex items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
          <ArrowLeft className="size-4" aria-hidden /> Export
        </Link>
        <ReportToolbar saleId={sale.id} evidence={evidence} notes={notes} room={showRoom} count={listed.length} />
      </div>

      <article className="mt-4 rounded-xl bg-white p-6 shadow-sm ring-1 ring-stone-200 print:p-0 print:shadow-none print:ring-0 sm:p-10">
        <header className="border-b border-stone-200 pb-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">{evidence ? "Pricing evidence report — internal" : "Inventory report"}</p>
          <h1 className="mt-1 text-2xl font-semibold text-stone-900">{sale.name}</h1>
          <p className="mt-1 text-sm text-stone-600">{[formatDateRange(sale.start_date, sale.end_date), saleLocation(sale)].filter(Boolean).join(" · ")}</p>
          {sale.is_demo ? <p className="mt-1 text-sm font-medium text-violet-700">DEMO DATA — sample sale; comparables are fixtures, not real market evidence.</p> : null}
          <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
            <div className="rounded-lg bg-stone-50 p-3">
              <dt className="text-xs text-stone-500">Approved items</dt>
              <dd className="text-lg font-semibold tabular-nums">{approved.length}</dd>
            </div>
            <div className="rounded-lg bg-stone-50 p-3">
              <dt className="text-xs text-stone-500">Total approved value</dt>
              <dd className="text-lg font-semibold tabular-nums" data-testid="report-total">
                {formatMoney(total)}
              </dd>
            </div>
            <div className="rounded-lg bg-stone-50 p-3">
              <dt className="text-xs text-stone-500">All items</dt>
              <dd className="text-lg font-semibold tabular-nums">{items.length}</dd>
            </div>
          </dl>
        </header>

        {listed.length === 0 ? (
          <p className="py-10 text-center text-sm text-stone-500">No approved items yet.</p>
        ) : (
          <ol className="divide-y divide-stone-200">
            {listed.map((i) => {
              const photo = primary[i.id];
              const itemComps = compsByItem.get(i.id) ?? [];
              return (
                <li key={i.id} className="report-item flex gap-4 py-5" data-testid="report-item">
                  {photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={photoUrl(photo, "thumb")} alt="" className="size-24 shrink-0 rounded-lg object-cover ring-1 ring-stone-200" />
                  ) : (
                    <div className="size-24 shrink-0 rounded-lg bg-stone-100" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-4">
                      <h2 className="font-semibold text-stone-900">
                        <span className="font-mono text-stone-500">#{itemNumber(i.item_number)}</span> {i.title ?? i.quick_label ?? "Untitled item"}
                      </h2>
                      <p className="shrink-0 text-lg font-semibold tabular-nums">{i.status === "approved" ? formatMoney(i.approved_price) : "—"}</p>
                    </div>
                    <p className="text-sm text-stone-600">
                      {[showRoom && i.location ? `Room: ${i.location}` : null, i.category, i.brand, i.model, i.condition !== "unknown" ? CONDITION_LABELS[i.condition] : null, i.quantity > 1 ? `Set of ${i.quantity} (one price)` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {i.description ? <p className="mt-1.5 text-sm leading-relaxed text-stone-700">{i.description}</p> : null}
                    {notes && i.operator_notes ? <p className="mt-1.5 text-sm italic text-stone-600">Internal note: {i.operator_notes}</p> : null}

                    {evidence ? (
                      <div className="mt-3 rounded-lg bg-stone-50 p-3 text-sm">
                        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                          <span>
                            Status: <strong>{STATUS_LABELS[i.status]}</strong>
                          </span>
                          <span>
                            AI suggestion: <strong>{formatMoney(i.suggested_tag_price)}</strong> ({formatRange(i.suggested_low, i.suggested_high)})
                            {isPricingStale(i, itemComps) ? <strong className="ml-1 text-amber-800">— out of date</strong> : null}
                          </span>
                          {i.approval_record ? <span>Price basis: <strong>{i.approval_record.price_basis === "operator" ? "operator-set" : "suggestion"}</strong></span> : null}
                          <span>
                            Operator price: <strong>{formatMoney(i.approved_price)}</strong>
                            {i.price_changed_by_operator ? " (changed)" : ""}
                          </span>
                          <EvidenceMeter quality={i.evidence_quality} compact />
                        </div>
                        {i.pricing_rationale ? <p className="mt-2 text-stone-700">{i.pricing_rationale}</p> : null}
                        {i.pricing_warnings.length ? (
                          <ul className="mt-2 list-disc pl-5 text-amber-900">
                            {currentPricingWarnings(i.pricing_warnings, itemComps).map((w) => (
                              <li key={w}>{w}</li>
                            ))}
                          </ul>
                        ) : null}
                        {itemComps.length ? (
                          <table className="mt-3 w-full text-left text-xs">
                            <thead className="text-stone-500">
                              <tr>
                                <th className="py-1 font-medium">Source</th>
                                <th className="py-1 font-medium">Type</th>
                                <th className="py-1 font-medium">Price</th>
                                <th className="py-1 font-medium">Listing</th>
                                <th className="py-1 font-medium">Used</th>
                              </tr>
                            </thead>
                            <tbody>
                              {itemComps.map((c) => (
                                <tr key={c.id} className="border-t border-stone-200 align-top">
                                  <td className="py-1 pr-2">
                                    <span className="font-mono">C{c.ref_number}</span> {c.source_name}
                                    {c.source_type === "demo_fixture" ? " (demo)" : ""}
                                  </td>
                                  <td className="py-1 pr-2 uppercase">{c.price_type}</td>
                                  <td className="py-1 pr-2 tabular-nums">
                                    {c.currency === "USD" ? formatMoney(c.price) : `${c.price} ${c.currency} (not used)`}
                                    {c.shipping != null ? ` +${formatMoney(c.shipping)} ship` : ""}
                                  </td>
                                  <td className="py-1 pr-2">
                                    {c.url ? (
                                      <a href={c.url} className="underline" target="_blank" rel="noopener noreferrer nofollow">
                                        {c.title}
                                      </a>
                                    ) : (
                                      c.title
                                    )}
                                  </td>
                                  <td className="py-1">{c.included ? "Yes" : "No"}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : (
                          <p className="mt-2 text-stone-500">No comparables recorded.</p>
                        )}
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        <footer className="mt-6 border-t border-stone-200 pt-4 text-xs text-stone-500">
          {brand.name} · {brand.disclaimer}
        </footer>
      </article>
    </div>
  );
}
