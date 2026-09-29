import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CaptureFlow } from "@/components/items/capture-flow";
import { getRepo } from "@/lib/db";
import { activeAiProvider } from "@/lib/env";
import { requireSale } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Add item" };

export default async function NewItemPage({ params }: PageProps<"/sales/[saleId]/items/new">) {
  const { saleId } = await params;
  const sale = await requireSale(saleId);
  const repo = await getRepo();
  const rooms = [...new Set((await repo.listItems(sale.id)).map((i) => i.location).filter((r): r is string => Boolean(r)))].sort();
  return (
    <div>
      <Link href={`/sales/${sale.id}`} className="mb-2 inline-flex min-h-10 items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
        <ArrowLeft className="size-4" aria-hidden /> {sale.name}
      </Link>
      <h1 className="mb-5 text-2xl font-semibold tracking-tight text-stone-900">Add item</h1>
      <CaptureFlow saleId={sale.id} saleName={sale.name} recognition={activeAiProvider() === "anthropic"} rooms={rooms} />
    </div>
  );
}
