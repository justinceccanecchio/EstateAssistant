import Link from "next/link";
import { ArrowLeft, BarChart3, CalendarDays, Camera, Download, ImagePlus, ListChecks, MapPin, Printer, Receipt, ShoppingBag } from "lucide-react";
import { Inventory } from "@/components/sales/inventory";
import { QueuePanel } from "@/components/sales/queue-panel";
import { RetryFailed } from "@/components/sales/retry-failed";
import { RoomAssignments } from "@/components/sales/room-assignments";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { listMembers } from "@/lib/services/accounts";
import { saleQueueProgress } from "@/lib/services/queue";
import { parseFilters } from "@/lib/inventory-filters";
import { PrepSummary } from "@/components/sales/prep-summary";
import { SaleDetailsEditor } from "@/components/sales/sale-details-editor";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { formatDateRange, formatMoney, saleLocation } from "@/lib/format";
import { getSaleInventory, requireSale } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/sales/[saleId]">) {
  const { saleId } = await params;
  try {
    const sale = await requireSale(saleId);
    return { title: sale.name };
  } catch {
    return { title: "Sale" };
  }
}

export default async function SalePage({ params, searchParams }: PageProps<"/sales/[saleId]">) {
  const { saleId } = await params;
  const filters = parseFilters(await searchParams);
  const ctx = await requirePageContext();
  const { sale, page, stats, outdated, errorItemIds } = await getSaleInventory(saleId, filters);
  const canManage = can(ctx.role, "manage_sales");
  const [members, progress] = await Promise.all([canManage ? listMembers(ctx.workspaceId) : Promise.resolve([]), saleQueueProgress(sale.id, sale.analysis_paused)]);
  const location = saleLocation(sale);
  const base = `/sales/${sale.id}`;

  return (
    <div className="space-y-6 pb-24 sm:pb-0">
      <div>
        <Link href="/dashboard" className="mb-2 inline-flex min-h-10 items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
          <ArrowLeft className="size-4" aria-hidden /> Projects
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
          <div className="hidden flex-wrap items-center gap-2 sm:flex">
            {canManage ? (
              <ButtonLink href={`${base}/import`} icon={<ImagePlus className="size-5" aria-hidden />}>
                Upload photos
              </ButtonLink>
            ) : null}
            <ButtonLink href={`${base}/items/new`} variant="secondary" icon={<Camera className="size-5" aria-hidden />}>
              Add item
            </ButtonLink>
            {canManage ? (
              <ButtonLink href={`${base}/review`} variant="secondary" icon={<ListChecks className="size-5" aria-hidden />}>
                Review{stats.needsReview ? ` (${stats.needsReview})` : ""}
              </ButtonLink>
            ) : null}
            <ButtonLink href={`${base}/export`} variant="secondary" icon={<Download className="size-5" aria-hidden />}>
              Export
            </ButtonLink>
            <details className="relative">
              <summary className="flex h-11 cursor-pointer list-none items-center rounded-lg px-3 text-sm font-medium text-stone-700 hover:bg-stone-100 [&::-webkit-details-marker]:hidden">More</summary>
              <div className="absolute right-0 z-30 mt-1 w-52 rounded-xl border border-stone-200 bg-white p-1 shadow-lg">
                <Link href={`${base}/tags`} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-stone-50">
                  <Printer className="size-4" aria-hidden /> Print tags
                </Link>
                {can(ctx.role, "estimates") ? (
                  <Link href={`${base}/estimate`} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-stone-50">
                    <BarChart3 className="size-4" aria-hidden /> Estimate
                  </Link>
                ) : null}
                <Link href={`${base}/sell`} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-stone-50">
                  <ShoppingBag className="size-4" aria-hidden /> Sale-day selling
                </Link>
                {canManage ? (
                  <Link href={`${base}/settlement`} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-stone-50">
                    <Receipt className="size-4" aria-hidden /> Settlement
                  </Link>
                ) : null}
              </div>
            </details>
          </div>
        </div>
      </div>

      {canManage && errorItemIds.length ? <RetryFailed saleId={sale.id} ids={errorItemIds} /> : null}

      {sale.mode === "walkthrough" ? (
        <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900">
          Walkthrough estimate: photograph the notable pieces, add rough counts for the rest on the{" "}
          <Link href={`${base}/estimate`} className="font-medium underline">
            estimate page
          </Link>
          , then give the client a report.
        </p>
      ) : null}

      <PrepSummary saleId={sale.id} stats={stats} outdated={outdated} />

      {stats.approved ? (
        <p className="-mt-3 text-xs text-stone-500">
          {stats.approved} approved · average {formatMoney(stats.averageApprovedPrice)}
          {stats.aiPriceCompared > 0 ? ` · you changed the suggested price on ${stats.aiPriceChanged} of ${stats.aiPriceCompared}` : ""}
          {stats.medianReviewMinutes != null ? ` · median ${formatMinutes(stats.medianReviewMinutes)} from AI draft to approval` : ""}
        </p>
      ) : null}

      {progress.total ? <QueuePanel saleId={sale.id} progress={progress} canManage={canManage} /> : null}

      {canManage ? <RoomAssignments saleId={sale.id} rooms={page.roomCounts} assignments={sale.room_assignments} members={members.map((m) => ({ id: m.user_id, name: m.name }))} /> : null}

      <Inventory saleId={sale.id} page={page} filters={filters} canBulk={canManage} members={members.map((m) => ({ id: m.user_id, name: m.name }))} />

      <div className="no-print fixed inset-x-0 bottom-0 z-20 border-t border-stone-200 bg-white/95 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:hidden">
        {/* Narrower padding so both buttons fit a 320px phone (the large size alone is a few pixels too wide). */}
        <div className="flex gap-2">
          {canManage ? (
            <ButtonLink href={`${base}/import`} size="lg" className="flex-1 px-4!" icon={<ImagePlus className="size-5" aria-hidden />}>
              Upload photos
            </ButtonLink>
          ) : null}
          <ButtonLink href={`${base}/items/new`} size="lg" variant={canManage ? "secondary" : "primary"} className={canManage ? "px-4!" : "flex-1 px-4!"}>
            Add item
          </ButtonLink>
          {canManage ? null : (
            <ButtonLink href={`${base}/sell`} size="lg" variant="secondary" className="px-4!">
              Sell
            </ButtonLink>
          )}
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
