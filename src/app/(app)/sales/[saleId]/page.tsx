import Link from "next/link";
import { ArrowLeft, CalendarDays, Camera, Download, ListChecks, MapPin, Printer } from "lucide-react";
import { Inventory, type InventoryItem } from "@/components/sales/inventory";
import { SaleDetailsEditor } from "@/components/sales/sale-details-editor";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Stat } from "@/components/ui/card";
import { formatDateRange, formatMoney, saleLocation } from "@/lib/format";
import { photoUrl } from "@/lib/photo-url";
import { getSaleWorkspace } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/sales/[saleId]">) {
  const { saleId } = await params;
  try {
    const { sale } = await getSaleWorkspace(saleId);
    return { title: sale.name };
  } catch {
    return { title: "Sale" };
  }
}

export default async function SalePage({ params }: PageProps<"/sales/[saleId]">) {
  const { saleId } = await params;
  const { sale, items, primary, photoCounts, compCounts, stats } = await getSaleWorkspace(saleId);
  const inventory: InventoryItem[] = items.map((i) => ({
    id: i.id,
    item_number: i.item_number,
    status: i.status,
    title: i.title,
    quick_label: i.quick_label,
    category: i.category,
    brand: i.brand,
    model: i.model,
    suggested_tag_price: i.suggested_tag_price,
    suggested_low: i.suggested_low,
    suggested_high: i.suggested_high,
    approved_price: i.approved_price,
    evidence_quality: i.evidence_quality,
    specialist_review: i.specialist_review,
    missing_information: i.missing_information,
    ai_error: i.ai_error,
    created_at: i.created_at,
    updated_at: i.updated_at,
    quantity: i.quantity,
    photoUrl: primary[i.id] ? photoUrl(primary[i.id], "thumb") : null,
    photoCount: photoCounts[i.id] ?? 0,
    compCount: compCounts[i.id] ?? 0,
  }));
  const location = saleLocation(sale);
  const base = `/sales/${sale.id}`;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/dashboard" className="mb-3 inline-flex items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
          <ArrowLeft className="size-4" aria-hidden /> Sales
        </Link>
        <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">{sale.name}</h1>
              {sale.is_demo ? <Badge tone="violet">Demo data</Badge> : null}
              <Badge tone={sale.status === "active" ? "brand" : "neutral"} className="capitalize">
                {sale.status}
              </Badge>
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-stone-600">
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="size-4 text-stone-400" aria-hidden />
                {formatDateRange(sale.start_date, sale.end_date)}
              </span>
              {location ? (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="size-4 text-stone-400" aria-hidden />
                  {location}
                </span>
              ) : null}
              <SaleDetailsEditor sale={sale} />
            </div>
          </div>
          <div className="hidden flex-wrap gap-2 sm:flex xl:flex-nowrap">
            <ButtonLink href={`${base}/items/new`} size="lg" icon={<Camera className="size-5" aria-hidden />}>
              Add Items
            </ButtonLink>
            <ButtonLink href={`${base}/review`} size="lg" variant="secondary" icon={<ListChecks className="size-5" aria-hidden />}>
              Batch Review{stats.needsReview ? ` (${stats.needsReview})` : ""}
            </ButtonLink>
            <ButtonLink href={`${base}/tags`} size="lg" variant="secondary" icon={<Printer className="size-5" aria-hidden />}>
              Print Tags
            </ButtonLink>
            <ButtonLink href={`${base}/export`} size="lg" variant="secondary" icon={<Download className="size-5" aria-hidden />}>
              Export
            </ButtonLink>
          </div>
          {/* Mobile secondary actions */}
          <div className="grid grid-cols-3 gap-2 sm:hidden">
            <ButtonLink href={`${base}/review`} variant="secondary" size="sm" className="h-11">
              Review{stats.needsReview ? ` (${stats.needsReview})` : ""}
            </ButtonLink>
            <ButtonLink href={`${base}/tags`} variant="secondary" size="sm" className="h-11">
              Tags
            </ButtonLink>
            <ButtonLink href={`${base}/export`} variant="secondary" size="sm" className="h-11">
              Export
            </ButtonLink>
          </div>
        </div>
      </div>

      <section aria-label="Sale metrics" className="grid grid-cols-3 gap-2 sm:gap-3 md:grid-cols-5">
        <Stat label="Items" value={stats.total} hint={stats.analyzing ? `${stats.analyzing} analyzing` : undefined} />
        <Stat label="Needs review" value={stats.needsReview} hint={stats.errors ? `${stats.errors} failed` : undefined} />
        <div className="hidden md:block">
          <Stat label="Approved" value={stats.approved} />
        </div>
        <div className="hidden md:block">
          <Stat label="Avg approved price" value={formatMoney(stats.averageApprovedPrice)} />
        </div>
        <Stat label="Approved value" value={formatMoney(stats.approvedValue)} hint={<span className="md:hidden">{stats.approved} approved</span>} />
      </section>
      {stats.aiPriceCompared > 0 || stats.medianReviewMinutes != null ? (
        <p className="-mt-3 hidden text-xs text-stone-500 sm:block">
          {stats.aiPriceCompared > 0
            ? `You changed the AI-suggested price on ${stats.aiPriceChanged} of ${stats.aiPriceCompared} approved items with a suggestion.`
            : null}{" "}
          {stats.medianReviewMinutes != null ? `Median time from AI draft to approval: ${formatMinutes(stats.medianReviewMinutes)}.` : null}
        </p>
      ) : null}

      <Inventory saleId={sale.id} items={inventory} />

      {/* Sticky mobile primary action */}
      <div className="no-print fixed inset-x-0 bottom-0 z-20 border-t border-stone-200 bg-white/95 p-3 backdrop-blur sm:hidden">
        <ButtonLink href={`${base}/items/new`} size="lg" className="w-full" icon={<Camera className="size-5" aria-hidden />}>
          Add Items
        </ButtonLink>
      </div>
    </div>
  );
}

function formatMinutes(m: number) {
  if (m < 60) return `${Math.round(m)} min`;
  const h = m / 60;
  if (h < 48) return `${Math.round(h * 10) / 10} hr`;
  return `${Math.round(h / 24)} days`;
}
