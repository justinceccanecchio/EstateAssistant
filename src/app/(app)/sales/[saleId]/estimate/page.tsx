import Link from "next/link";
import { ArrowLeft, FileDown, FileText } from "lucide-react";
import { AssumptionsEditor, RoughEntries } from "@/components/estimates/estimate-editor";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader, Stat } from "@/components/ui/card";
import { requirePageContext } from "@/lib/auth/context";
import { formatMoney } from "@/lib/format";
import { saleEstimate } from "@/lib/services/estimates";

export const dynamic = "force-dynamic";
export const metadata = { title: "Estimate" };

const pct = (n: number) => `${Math.round(n * 100)}%`;

export default async function EstimatePage({ params }: { params: Promise<{ saleId: string }> }) {
  const { saleId } = await params;
  const ctx = await requirePageContext("estimates");
  const e = await saleEstimate(ctx, saleId);
  const { result: r, sale } = e;
  const max = r.gross.high || 1;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <Link href={`/sales/${sale.id}`} className="mb-2 inline-flex min-h-10 items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
          <ArrowLeft className="size-4" aria-hidden /> {sale.name}
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight text-stone-900">
              Sale estimate {sale.mode === "walkthrough" ? <Badge tone="blue">Walkthrough</Badge> : null}
            </h1>
            <p className="mt-1 text-sm text-stone-600">A range for planning and for the client conversation—not a guarantee or an appraisal.</p>
          </div>
          <div className="flex gap-2">
            <ButtonLink href={`/sales/${sale.id}/estimate/report`} variant="secondary" icon={<FileText className="size-4" aria-hidden />}>
              Client report
            </ButtonLink>
            <ButtonLink href={`/api/sales/${sale.id}/estimate/pdf`} prefetch={false} icon={<FileDown className="size-4" aria-hidden />}>
              Download PDF
            </ButtonLink>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="estimate-summary">
        <Stat label="Expected sales" value={formatMoney(r.gross.expected)} hint={`${formatMoney(r.gross.low)} – ${formatMoney(r.gross.high)}`} />
        <Stat label={`Commission (${r.commissionPct}%)`} value={formatMoney(r.commission.expected)} />
        <Stat label="Fees" value={formatMoney(r.fees)} />
        <Stat label="Client's net (expected)" value={<span data-testid="estimate-net">{formatMoney(r.net.expected)}</span>} hint={`${formatMoney(r.net.low)} – ${formatMoney(r.net.high)}`} />
      </div>

      <Card className="p-4 sm:p-5">
        <div className="space-y-3">
          {(["low", "expected", "high"] as const).map((k) => (
            <div key={k}>
              <div className="flex justify-between text-sm">
                <span className="capitalize text-stone-600">{k}</span>
                <span className="font-semibold tabular-nums">{formatMoney(r.gross[k])}</span>
              </div>
              <div className="mt-1 h-3 rounded-full bg-stone-100">
                <div className={k === "expected" ? "h-full rounded-full bg-brand-600" : "h-full rounded-full bg-brand-200"} style={{ width: `${(r.gross[k] / max) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
        <p className="mt-4 text-sm text-stone-600">
          Based on {r.priced.count.toLocaleString()} priced item{r.priced.count === 1 ? "" : "s"} ({r.priced.approved} approved, {r.priced.draft} draft, {r.priced.suggested} suggested) with tag value {formatMoney(r.listValue)}
          {r.rough.entries ? `, plus ${r.rough.entries} walkthrough guess${r.rough.entries === 1 ? "" : "es"} (about ${r.rough.things.toLocaleString()} things)` : ""}.
        </p>
        {r.unpriced ? (
          <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="estimate-unpriced">
            {r.unpriced.toLocaleString()} item{r.unpriced === 1 ? " has" : "s have"} no price yet and {r.unpriced === 1 ? "is" : "are"} not included. Price or analyze them to tighten the estimate.
          </p>
        ) : null}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="By sale day" description="Expected sales after each day's discount" />
          <table className="w-full text-sm">
            <tbody className="divide-y divide-stone-100">
              {r.byDay.map((d) => (
                <tr key={d.day}>
                  <td className="px-4 py-2 sm:px-5">Day {d.day}</td>
                  <td className="px-2 py-2 text-stone-600">{pct(d.share)} of sold items</td>
                  <td className="px-2 py-2 text-stone-600">{d.discount ? `${pct(d.discount)} off` : "full price"}</td>
                  <td className="px-4 py-2 text-right font-medium tabular-nums sm:px-5">{formatMoney(d.gross)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card>
          <CardHeader title="By category" description="Sell-through used for each" />
          <table className="w-full text-sm">
            <tbody className="divide-y divide-stone-100">
              {r.byCategory.slice(0, 12).map((c) => (
                <tr key={c.category}>
                  <td className="px-4 py-2 sm:px-5">{c.category}</td>
                  <td className="px-2 py-2 text-stone-600">{c.items.toLocaleString()}</td>
                  <td className="px-2 py-2 text-stone-600">{pct(c.sellThrough)}</td>
                  <td className="px-4 py-2 text-right font-medium tabular-nums sm:px-5">{formatMoney(c.expected)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>

      {e.history ? (
        <p className="text-sm text-stone-600">
          {e.company.is_demo ? "The demo company's sample sales" : "Your finished sales"} sold {e.history.soldCount} of {e.history.listedCount} approved items ({pct(e.history.soldCount / e.history.listedCount)}){e.company.is_demo ? " (sample data)" : ""}. You can use those numbers instead of the defaults below.
        </p>
      ) : (
        <p className="text-sm text-stone-500">Once you&apos;ve finished a sale or two with sale-day selling, your own sell-through and discounts can replace these defaults.</p>
      )}

      <AssumptionsEditor saleId={sale.id} assumptions={r.assumptions} commissionPct={e.commissionPct} fees={e.fees} history={e.history} hasSaleOverrides={e.source.sale || sale.commission_pct != null || sale.fees.length > 0} />
      <RoughEntries saleId={sale.id} entries={e.rough} />
    </div>
  );
}
