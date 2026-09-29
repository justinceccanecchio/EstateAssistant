import Link from "next/link";
import { ArrowLeft, CalendarDays, Camera, Download, ListChecks, MapPin, Printer } from "lucide-react";
import { Inventory, type InventoryItem } from "@/components/sales/inventory";
import { parseFilters } from "@/lib/inventory-filters";
import { PrepSummary } from "@/components/sales/prep-summary";
import { SaleDetailsEditor } from "@/components/sales/sale-details-editor";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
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

export default async function SalePage({ params, searchParams }: PageProps<"/sales/[saleId]">) {
  const { saleId } = await params;
  const filters = parseFilters(await searchParams);
  const { sale, items, primary, photoCounts, stale, stats } = await getSaleWorkspace(saleId);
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
    approved_price: i.approved_price,
    evidence_quality: i.evidence_quality,
    specialist_review: i.specialist_review,
    missing_information: i.missing_information,
    created_at: i.created_at,
    quantity: i.quantity,
    location: i.location,
    photoUrl: primary[i.id] ? photoUrl(primary[i.id], "thumb") : null,
    photoCount: photoCounts[i.id] ?? 0,
    pricingStale: stale[i.id] ?? false,
  }));
  const outdated = inventory.filter((i) => i.pricingStale && i.status !== "approved").length;
  const location = saleLocation(sale);
  const base = `/sales/${sale.id}`;

  return (
    <div className="space-y-6 pb-24 sm:pb-0">
      <div>
        <Link href="/dashboard" className="mb-2 inline-flex min-h-10 items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
          <ArrowLeft className="size-4" aria-hidden /> Sales
        </Link>
        <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">{sale.name}</h1>
              {sale.is_demo ? <Badge tone="violet">Demo data</Badge> : null}
              {sale.status !== "active" ? <Badge className="capitalize">{sale.status}</Badge> : null}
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
              Add item
            </ButtonLink>
            <ButtonLink href={`${base}/review`} size="lg" variant="secondary" icon={<ListChecks className="size-5" aria-hidden />}>
              Review{stats.needsReview ? ` (${stats.needsReview})` : ""}
            </ButtonLink>
            <ButtonLink href={`${base}/tags`} size="lg" variant="secondary" icon={<Printer className="size-5" aria-hidden />}>
              Tags
            </ButtonLink>
            <ButtonLink href={`${base}/export`} size="lg" variant="secondary" icon={<Download className="size-5" aria-hidden />}>
              Export
            </ButtonLink>
          </div>
        </div>
      </div>

      <PrepSummary saleId={sale.id} stats={stats} outdated={outdated} />

      {stats.approved ? (
        <p className="-mt-3 text-xs text-stone-500">
          {stats.approved} approved · average {formatMoney(stats.averageApprovedPrice)}
          {stats.aiPriceCompared > 0 ? ` · you changed the suggested price on ${stats.aiPriceChanged} of ${stats.aiPriceCompared}` : ""}
          {stats.medianReviewMinutes != null ? ` · median ${formatMinutes(stats.medianReviewMinutes)} from AI draft to approval` : ""}
        </p>
      ) : null}

      <Inventory saleId={sale.id} items={inventory} initialFilters={filters} />

      <div className="no-print fixed inset-x-0 bottom-0 z-20 border-t border-stone-200 bg-white/95 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:hidden">
        <div className="flex gap-2">
          <ButtonLink href={`${base}/items/new`} size="lg" className="flex-1" icon={<Camera className="size-5" aria-hidden />}>
            Add item
          </ButtonLink>
          <ButtonLink href={`${base}/review`} size="lg" variant="secondary">
            Review{stats.needsReview ? ` (${stats.needsReview})` : ""}
          </ButtonLink>
        </div>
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
