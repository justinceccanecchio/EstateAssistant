import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CaptureFlow } from "@/components/items/capture-flow";
import { requireSale } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Add items" };

export default async function NewItemPage({ params }: PageProps<"/sales/[saleId]/items/new">) {
  const { saleId } = await params;
  const sale = await requireSale(saleId);
  return (
    <div>
      <Link href={`/sales/${sale.id}`} className="mb-3 inline-flex items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
        <ArrowLeft className="size-4" aria-hidden /> {sale.name}
      </Link>
      <h1 className="mb-5 text-2xl font-semibold tracking-tight text-stone-900">Add items</h1>
      <CaptureFlow saleId={sale.id} saleName={sale.name} />
    </div>
  );
}
