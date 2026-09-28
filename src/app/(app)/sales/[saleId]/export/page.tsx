import Link from "next/link";
import { ArrowLeft, FileSpreadsheet, FileText, Scale, Tags } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getRepo } from "@/lib/db";
import { formatMoney } from "@/lib/format";
import { requireSale } from "@/lib/queries";
import { saleStats } from "@/lib/stats";

export const dynamic = "force-dynamic";
export const metadata = { title: "Export" };

export default async function ExportPage({ params }: PageProps<"/sales/[saleId]/export">) {
  const { saleId } = await params;
  const sale = await requireSale(saleId);
  const repo = await getRepo();
  const stats = saleStats(await repo.listItems(sale.id));
  const base = `/sales/${sale.id}`;

  const options = [
    {
      icon: FileSpreadsheet,
      title: "Inventory spreadsheet (CSV)",
      text: `Every item with descriptions, AI suggestions, approved prices, status, notes, and the comparables used. Opens in Excel, Numbers, or Google Sheets.`,
      actions: (
        <>
          <ButtonLink href={`/api/sales/${sale.id}/export/csv`} prefetch={false} download>
            Download CSV
          </ButtonLink>
          <ButtonLink href={`/api/sales/${sale.id}/export/csv?scope=approved`} prefetch={false} variant="secondary" download>
            Approved only
          </ButtonLink>
        </>
      ),
    },
    {
      icon: FileText,
      title: "Inventory report (PDF / print)",
      text: `Sale details, photos, descriptions and approved prices — ${stats.approved} approved item${stats.approved === 1 ? "" : "s"} totaling ${formatMoney(stats.approvedValue)}.`,
      actions: (
        <>
          <ButtonLink href={`/api/sales/${sale.id}/export/pdf`} prefetch={false}>
            Download PDF
          </ButtonLink>
          <ButtonLink href={`${base}/report`} variant="secondary">
            Preview &amp; print
          </ButtonLink>
        </>
      ),
    },
    {
      icon: Scale,
      title: "Pricing evidence report (internal)",
      text: "For explaining decisions: AI recommendation, your price, comparable evidence and warnings for every item.",
      actions: (
        <ButtonLink href={`${base}/report?type=evidence`} variant="secondary">
          Open evidence report
        </ButtonLink>
      ),
    },
    {
      icon: Tags,
      title: "Price tags",
      text: "Letter-size sheets, 4 or 8 tags per page, with optional QR codes.",
      actions: (
        <ButtonLink href={`${base}/tags`} variant="secondary">
          Open tag center
        </ButtonLink>
      ),
    },
  ];

  return (
    <div className="mx-auto max-w-3xl">
      <Link href={base} className="mb-3 inline-flex items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
        <ArrowLeft className="size-4" aria-hidden /> {sale.name}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Export</h1>
      <p className="mt-1 text-sm text-stone-600">
        {stats.total} items · {stats.approved} approved · {stats.needsReview} need review
      </p>
      <div className="mt-6 space-y-3">
        {options.map((o) => (
          <Card key={o.title} className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
            <o.icon className="size-6 shrink-0 text-brand-600" aria-hidden />
            <div className="flex-1">
              <h2 className="font-semibold text-stone-900">{o.title}</h2>
              <p className="mt-0.5 text-sm text-stone-600">{o.text}</p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">{o.actions}</div>
          </Card>
        ))}
      </div>
    </div>
  );
}
