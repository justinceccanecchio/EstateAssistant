import Link from "next/link";
import { ArrowLeft, FileDown, Printer } from "lucide-react";
import { PrintButton } from "@/components/estimates/print-button";
import { Leftovers } from "@/components/settlement/leftovers";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader, Stat } from "@/components/ui/card";
import { requirePageContext } from "@/lib/auth/context";
import { formatMoney, itemNumber } from "@/lib/format";
import { settlement } from "@/lib/services/settlement";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settlement" };

export default async function SettlementPage({ params }: { params: Promise<{ saleId: string }> }) {
  const { saleId } = await params;
  const ctx = await requirePageContext("manage_sales");
  const st = await settlement(ctx, saleId);
  const { sale } = st;
  return (
    <div className="print-plain mx-auto max-w-5xl space-y-6">
      <div className="no-print">
        <Link href={`/sales/${sale.id}`} className="mb-2 inline-flex min-h-10 items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
          <ArrowLeft className="size-4" aria-hidden /> {sale.name}
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Settlement</h1>
            <p className="mt-1 text-sm text-stone-600">What sold, what&apos;s left, and what the client is owed.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={`/api/sales/${sale.id}/settlement/csv`} prefetch={false} variant="secondary" icon={<FileDown className="size-4" aria-hidden />}>
              CSV
            </ButtonLink>
            <ButtonLink href={`/api/sales/${sale.id}/settlement/unsold`} prefetch={false} variant="secondary" icon={<FileDown className="size-4" aria-hidden />}>
              Unsold CSV
            </ButtonLink>
            <ButtonLink href={`/api/sales/${sale.id}/settlement/pdf`} prefetch={false} icon={<Printer className="size-4" aria-hidden />}>
              Settlement PDF
            </ButtonLink>
            <PrintButton saleId={sale.id} type="settlement_print" />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="settlement-summary">
        <Stat label="Gross sales" value={formatMoney(st.gross)} hint={st.lotsTotal ? `incl. ${formatMoney(st.lotsTotal)} from lots` : undefined} />
        <Stat label={`Commission (${st.commissionPct}%)`} value={formatMoney(st.commission)} />
        <Stat label="Fees" value={formatMoney(st.feesTotal)} />
        <Stat label="Due to client" value={<span data-testid="settlement-net">{st.gross ? formatMoney(st.net) : "—"}</span>} />
      </div>
      <p className="text-sm text-stone-600">
        {st.records.length.toLocaleString()} sales · {formatMoney(st.discountsGiven)} in discounts off tag prices · cash {formatMoney(st.byPayment.cash)} · card {formatMoney(st.byPayment.card)}
        {st.byPayment.other ? ` · other ${formatMoney(st.byPayment.other)}` : ""}
      </p>

      <div className="no-print">
        <Leftovers saleId={sale.id} lots={st.lots.map((l) => ({ id: l.id, name: l.name, disposition: l.disposition, itemCount: l.itemCount, tagValue: l.tagValue, buyer: l.buyer, amount: l.amount, status: l.status }))} unsoldCount={st.unsold.length} unsoldTagValue={st.unsoldTagValue} canEdit />
      </div>

      <Card>
        <CardHeader title="By sale day" />
        <table className="w-full text-sm">
          <tbody className="divide-y divide-stone-100">
            {st.byDay.length === 0 ? (
              <tr>
                <td className="px-4 py-3 text-stone-500 sm:px-5">No sales recorded yet. Use Sell on sale day.</td>
              </tr>
            ) : null}
            {st.byDay.map((d) => (
              <tr key={d.day}>
                <td className="px-4 py-2 sm:px-5">Day {d.day}</td>
                <td className="px-2 py-2 text-stone-600">{d.count.toLocaleString()} items</td>
                <td className="px-4 py-2 text-right font-medium tabular-nums sm:px-5">{formatMoney(d.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {st.records.length ? (
        <Card>
          <CardHeader title={`Item sales (${st.records.length})`} />
          <div className="max-h-[32rem] overflow-y-auto print:max-h-none">
            <table className="w-full text-sm">
              <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
                <tr>
                  <th className="px-4 py-2 font-medium sm:px-5">#</th>
                  <th className="px-2 py-2 font-medium">Item</th>
                  <th className="px-2 py-2 font-medium">Day</th>
                  <th className="px-2 py-2 text-right font-medium">Tag</th>
                  <th className="px-4 py-2 text-right font-medium sm:px-5">Sold</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {st.records.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-1.5 font-mono text-stone-500 sm:px-5">{itemNumber(r.item_number)}</td>
                    <td className="px-2 py-1.5">
                      {r.quantity > 1 ? `${r.quantity} × ` : ""}
                      {r.title}
                    </td>
                    <td className="px-2 py-1.5 text-stone-600">
                      {r.sale_day} · {r.payment_method}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-stone-500">{formatMoney(r.list_price)}</td>
                    <td className="px-4 py-1.5 text-right tabular-nums sm:px-5">{formatMoney(r.sold_price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
