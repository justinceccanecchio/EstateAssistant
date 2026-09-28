import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BatchReview, type ReviewItem } from "@/components/review/batch-review";
import { getRepo } from "@/lib/db";
import { photoUrl } from "@/lib/photo-url";
import { requireSale } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Batch review" };

export default async function ReviewPage({ params }: PageProps<"/sales/[saleId]/review">) {
  const { saleId } = await params;
  const sale = await requireSale(saleId);
  const repo = await getRepo();
  const [items, photos] = await Promise.all([repo.listItems(sale.id), repo.listSalePhotos(sale.id)]);
  const photosByItem = new Map<string, string[]>();
  for (const p of photos) photosByItem.set(p.item_id, [...(photosByItem.get(p.item_id) ?? []), photoUrl(p)]);
  const queue: ReviewItem[] = items
    .filter((i) => i.status !== "approved")
    .sort((a, b) => {
      const rank = (s: string) => (s === "ready" ? 0 : s === "needs_review" ? 1 : s === "error" ? 2 : s === "draft" ? 3 : 4);
      return rank(a.status) - rank(b.status) || a.item_number - b.item_number;
    })
    .map((i) => ({ ...i, photoUrls: photosByItem.get(i.id) ?? [] }));

  return (
    <div>
      <Link href={`/sales/${sale.id}`} className="mb-3 inline-flex items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
        <ArrowLeft className="size-4" aria-hidden /> {sale.name}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Batch review</h1>
      <p className="mt-1 text-sm text-stone-600">Approve items one after another. Ready items come first.</p>
      <BatchReview saleId={sale.id} initial={queue} />
    </div>
  );
}
