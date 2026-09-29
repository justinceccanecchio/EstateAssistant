import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { SellConsole } from "@/components/selling/sell-console";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { liveSummary } from "@/lib/services/selling";
import { requireSale } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sell" };

export default async function SellPage({ params }: { params: Promise<{ saleId: string }> }) {
  const { saleId } = await params;
  const ctx = await requirePageContext("sell");
  const sale = await requireSale(saleId);
  const summary = await liveSummary(ctx, sale.id);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <Link href={`/sales/${sale.id}`} className="inline-flex min-h-10 items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
          <ArrowLeft className="size-4" aria-hidden /> {sale.name}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Sell</h1>
      </div>
      <SellConsole saleId={sale.id} initial={summary} canVoid={can(ctx.role, "manage_sales")} />
    </div>
  );
}
