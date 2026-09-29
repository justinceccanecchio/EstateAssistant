import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CsvImport } from "@/components/import/csv-import";
import { PhotoImport } from "@/components/import/photo-import";
import { requirePageContext } from "@/lib/auth/context";
import { activeAiProvider } from "@/lib/env";
import { requireSale } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Upload photos" };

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
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Upload photos</h1>
        <p className="mt-1 text-sm text-stone-600">Add photos, check how they&apos;re grouped into items, then analyze.</p>
      </div>
      {activeAiProvider() === "none" ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" role="note" data-testid="ai-not-configured">
          AI analysis isn&apos;t set up on this server yet. You can upload and organize photos now; analysis will work once an administrator adds an Anthropic API key.
        </p>
      ) : null}
      <PhotoImport saleId={sale.id} canAnalyze />
      <details className="rounded-xl border border-stone-200 bg-white">
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-stone-700">Have a spreadsheet of items instead?</summary>
        <div className="border-t border-stone-100">
          <CsvImport saleId={sale.id} />
        </div>
      </details>
    </div>
  );
}
