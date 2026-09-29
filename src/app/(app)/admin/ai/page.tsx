import { dates, Empty, PageTitle, StatCard, str, Table, Tabs, td, usd, type Search } from "@/components/admin/ui";
import { loadRealScope } from "@/lib/admin/data";
import { analysisStats, inRange, NON_REAL_PROVIDERS } from "@/lib/admin/model";
import { requirePlatformAdmin } from "@/lib/auth/context";

export const metadata = { title: "Admin · AI usage" };

export default async function AdminAi({ searchParams }: { searchParams: Promise<Search> }) {
  await requirePlatformAdmin();
  const sp = await searchParams;
  const { from, to } = dates(sp);
  const company = str(sp, "company");
  const { scope } = await loadRealScope();
  const orgOf = (id: string) => scope.itemToOrg.get(id);
  const total = analysisStats(scope, { from, to, org: company || undefined, orgOf });
  const byBusiness = scope.orgs
    .filter((w) => !company || w.id === company)
    .map((w) => ({ w, s: analysisStats(scope, { from, to, org: w.id, orgOf }) }))
    .filter(({ s }) => s.succeededRuns || s.failedRuns || s.pending || s.estimatedCostUsd);
  // Per-day table from real analysis runs in range.
  const days = new Map<string, { ok: number; failed: number; cost: number }>();
  for (const r of scope.runs) {
    const at = r.completed_at ?? r.started_at;
    if (r.operation !== "item_analysis" || (company && orgOf(r.item_id) !== company) || ((from || to) && !inRange(at, from, to))) continue;
    const d = (at ?? "").slice(0, 10);
    const e = days.get(d) ?? { ok: 0, failed: 0, cost: 0 };
    if (r.status === "succeeded") e.ok += 1;
    else if (r.status === "failed") e.failed += 1;
    e.cost += r.estimated_cost_usd ?? 0;
    days.set(d, e);
  }
  const dayRows = [...days.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 60);
  return (
    <div className="space-y-5">
      <Tabs current="/admin/ai" />
      <PageTitle title="AI usage and reliability" description={`Real AI analyses only (offline test and fixture runs — ${[...NON_REAL_PROVIDERS].join(", ")} — are excluded). Costs are estimates from recorded token usage.`} />
      <form method="get" action="/admin/ai" className="flex flex-wrap items-end gap-2 rounded-xl border border-stone-200 bg-white p-3" role="search">
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-stone-600">Business</span>
          <select name="company" defaultValue={company} className="h-10 max-w-56 rounded-lg border border-stone-300 px-2">
            <option value="">All businesses</option>
            {scope.orgs.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-stone-600">From</span>
          <input type="date" name="from" defaultValue={from} className="h-10 rounded-lg border border-stone-300 px-2" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-stone-600">To</span>
          <input type="date" name="to" defaultValue={to} className="h-10 rounded-lg border border-stone-300 px-2" />
        </label>
        <button type="submit" className="h-10 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700">
          Apply
        </button>
      </form>
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="ai-stats">
        <StatCard label="Successful analyses" value={total.succeededRuns} hint={`${total.analyzedItems} distinct items`} />
        <StatCard label="Waiting / running" value={total.pending} hint="Right now" />
        <StatCard label="Failed" value={total.failedRuns} />
        <StatCard label="AI cost (estimated)" value={usd(total.estimatedCostUsd)} hint={total.runsWithoutCost ? `${total.runsWithoutCost} calls without cost data` : undefined} />
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-stone-900">Why analyses failed</h2>
        <Table head={["Reason", "Count"]} empty={total.reasons.length ? null : <Empty>No failures in this range.</Empty>}>
          {total.reasons.map((r) => (
            <tr key={r.reason}>
              <td className={td}>{r.reason}</td>
              <td className={`${td} tabular-nums`}>{r.count}</td>
            </tr>
          ))}
        </Table>
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-stone-900">By business</h2>
        <Table head={["Business", "Items analyzed", "Successful", "Failed", "Waiting", "Est. cost"]} empty={byBusiness.length ? null : <Empty>No AI usage recorded in this range.</Empty>}>
          {byBusiness.map(({ w, s }) => (
            <tr key={w.id}>
              <td className={td}>{w.name}</td>
              <td className={`${td} tabular-nums`}>{s.analyzedItems}</td>
              <td className={`${td} tabular-nums`}>{s.succeededRuns}</td>
              <td className={`${td} tabular-nums`}>{s.failedRuns}</td>
              <td className={`${td} tabular-nums`}>{s.pending}</td>
              <td className={`${td} tabular-nums`}>{usd(s.estimatedCostUsd)}</td>
            </tr>
          ))}
        </Table>
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-stone-900">By day</h2>
        <Table head={["Date", "Successful", "Failed", "Est. cost"]} empty={dayRows.length ? null : <Empty>No AI usage recorded in this range.</Empty>}>
          {dayRows.map(([d, e]) => (
            <tr key={d}>
              <td className={td}>{d}</td>
              <td className={`${td} tabular-nums`}>{e.ok}</td>
              <td className={`${td} tabular-nums`}>{e.failed}</td>
              <td className={`${td} tabular-nums`}>{usd(Math.round(e.cost * 100) / 100)}</td>
            </tr>
          ))}
        </Table>
      </section>
    </div>
  );
}
