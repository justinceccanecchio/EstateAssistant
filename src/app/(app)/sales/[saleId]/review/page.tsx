import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BatchReview, type ReviewItem } from "@/components/review/batch-review";
import { getRepo } from "@/lib/db";
import { photoUrl } from "@/lib/photo-url";
import { requireSale } from "@/lib/queries";
import { currentPricingWarnings, summarizeComparables } from "@/lib/pricing/engine";
import { isPricingStale } from "@/lib/pricing/fingerprint";
import { isActionable } from "@/lib/status";
import type { Comparable, EvidenceSnapshot } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Batch review" };

const RANK: Record<string, number> = { ready: 0, needs_review: 1, error: 2, draft: 3 };

export default async function ReviewPage({ params, searchParams }: PageProps<"/sales/[saleId]/review">) {
  const { saleId } = await params;
  const sp = await searchParams;
  const sale = await requireSale(saleId);
  const repo = await getRepo();
  const [items, photos, comps] = await Promise.all([repo.listItems(sale.id), repo.listSalePhotos(sale.id), repo.listSaleComparables(sale.id)]);
  const photosByItem = new Map<string, string[]>();
  for (const p of photos) photosByItem.set(p.item_id, [...(photosByItem.get(p.item_id) ?? []), photoUrl(p)]);
  const compsByItem = new Map<string, Comparable[]>();
  for (const c of comps) compsByItem.set(c.item_id, [...(compsByItem.get(c.item_id) ?? []), c]);

  const queue: ReviewItem[] = [];
  for (const i of items.filter((x) => isActionable(x.status)).sort((a, b) => RANK[a.status] - RANK[b.status] || a.item_number - b.item_number)) {
    const itemComps = compsByItem.get(i.id) ?? [];
    const stale = isPricingStale(i, itemComps);
    let used: EvidenceSnapshot[] = [];
    if (!stale && i.latest_pricing_run_id) {
      const run = (await repo.listPricingRuns(i.id)).find((r) => r.id === i.latest_pricing_run_id);
      used = (run?.evidence ?? []).filter((e) => e.used);
    }
    queue.push({ ...i, pricing_warnings: currentPricingWarnings(i.pricing_warnings, itemComps), photoUrls: photosByItem.get(i.id) ?? [], pricingStale: stale, usedEvidence: used, foundListings: summarizeComparables(itemComps).unselected });
  }
  const analyzing = items.filter((i) => i.status === "analyzing").map((i) => ({ id: i.id, item_number: i.item_number, label: i.title ?? i.quick_label ?? "Untitled item" }));

  return (
    <div>
      <Link href={`/sales/${sale.id}`} className="mb-2 inline-flex min-h-10 items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
        <ArrowLeft className="size-4" aria-hidden /> {sale.name}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Batch review</h1>
      <p className="mt-1 text-sm text-stone-600">Check each item and set its price. Ready items come first.</p>
      <BatchReview saleId={sale.id} items={queue} analyzing={analyzing} initialItemId={typeof sp.item === "string" ? sp.item : null} />
    </div>
  );
}
