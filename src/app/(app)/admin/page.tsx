import { notFound } from "next/navigation";
import { Card, CardHeader } from "@/components/ui/card";
import { requirePageContext } from "@/lib/auth/context";
import { planFor, usageFor } from "@/lib/billing/entitlements";
import { getRepo } from "@/lib/db";
import { formatMoney } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin" };

/**
 * Internal only: per-company PROJECTED revenue vs AI cost this period.
 * Projected = active plan's list price + calculated extra items. It is not
 * money received: payment records aren't tracked in the app yet.
 */
export default async function AdminPage() {
  const ctx = await requirePageContext();
  if (!ctx.isPlatformAdmin) notFound();
  const repo = await getRepo();
  const [companies, requests] = await Promise.all([repo.listWorkspaces(), repo.selectRows("demo_requests", { order: { field: "created_at", ascending: false }, limit: 50 })]);
  const rows = await Promise.all(
    companies.map(async (c) => {
      const usage = await usageFor(c);
      const plan = planFor(c);
      const members = await repo.countRows("memberships", { match: { org_id: c.id } });
      const revenue = c.subscription_status === "active" && !c.is_demo ? (plan.priceMonthly ?? 0) + usage.overageCostUsd : 0;
      return { c, plan, usage, members, revenue, margin: revenue - usage.aiCostUsd };
    }),
  );
  // The demo company is sample data: listed, but never part of the totals.
  const totals = rows.filter((r) => !r.c.is_demo).reduce((t, r) => ({ revenue: t.revenue + r.revenue, cost: t.cost + r.usage.aiCostUsd }), { revenue: 0, cost: 0 });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Platform admin</h1>
        <p className="mt-1 text-sm text-stone-600">
          This period (real companies only): projected revenue {formatMoney(totals.revenue)} · AI cost {formatMoney(totals.cost)} · projected margin {formatMoney(totals.revenue - totals.cost)}.
        </p>
        <p className="mt-1 text-xs text-stone-500" data-testid="projected-note">
          Projected revenue is the list price of each active subscription plus calculated extra items — not payments received. Actual payments live in Stripe; the app doesn&apos;t record them yet. AI cost comes from recorded token usage (offline runs cost $0).
        </p>
      </div>
      <Card>
        <CardHeader title={`Companies (${rows.length})`} />
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="admin-companies">
            <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
              <tr>
                {["Company", "Plan", "Status", "Seats", "Analyzed", "AI cost", "Projected revenue", "Projected margin"].map((h) => (
                  <th key={h} className="px-3 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {rows.map((r) => (
                <tr key={r.c.id}>
                  <td className="px-3 py-2 font-medium">
                    {r.c.name}
                    {r.c.is_demo ? <span className="ml-2 rounded bg-violet-50 px-1.5 py-0.5 text-xs font-normal text-violet-800">Sample — not counted</span> : null}
                  </td>
                  <td className="px-3 py-2">{r.plan.name}</td>
                  <td className="px-3 py-2">{r.c.subscription_status}</td>
                  <td className="px-3 py-2 tabular-nums">
                    {r.members}/{r.plan.seats}
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {r.usage.analyzed}/{r.usage.allowance}
                  </td>
                  <td className="px-3 py-2 tabular-nums">{formatMoney(r.usage.aiCostUsd)}</td>
                  <td className="px-3 py-2 tabular-nums">{formatMoney(r.revenue)}</td>
                  <td className={`px-3 py-2 tabular-nums ${r.margin < 0 ? "text-red-700" : ""}`}>{formatMoney(r.margin)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card>
        <CardHeader title={`Demo requests (${requests.length})`} />
        <ul className="divide-y divide-stone-100 text-sm">
          {requests.length === 0 ? <li className="px-4 py-3 text-stone-500 sm:px-5">None yet.</li> : null}
          {requests.map((d) => (
            <li key={d.id} className="px-4 py-2.5 sm:px-5">
              <span className="font-medium">{d.company}</span> · {d.name} · {d.email}
              {d.sales_per_year ? ` · ${d.sales_per_year} sales/yr` : ""} · {new Date(d.created_at).toLocaleDateString()}
              {d.message ? <p className="text-stone-600">{d.message}</p> : null}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
