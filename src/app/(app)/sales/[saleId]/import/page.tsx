import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CsvImport } from "@/components/import/csv-import";
import { PhotoImport } from "@/components/import/photo-import";
import { requirePageContext } from "@/lib/auth/context";
import { requireSale } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Import" };

export default async function ImportPage({ params }: { params: Promise<{ saleId: string }> }) {
  const { saleId } = await params;
  await requirePageContext("manage_sales");
  const sale = await requireSale(saleId);
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <Link href={`/sales/${sale.id}`} className="inline-flex min-h-10 items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
          <ArrowLeft className="size-4" aria-hidden /> {sale.name}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Import</h1>
      </div>
      <PhotoImport saleId={sale.id} canAnalyze />
      <CsvImport saleId={sale.id} />
    </div>
  );
}
