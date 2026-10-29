import Link from "next/link";
import { StripeSetupCheck } from "@/components/admin/stripe-check";
import { fmtDateTime, NOT_TRACKED, PageTitle, StatCard, Tabs, usd } from "@/components/admin/ui";
import { loadRealScope } from "@/lib/admin/data";
import { ACTIVE_DEFINITION, overview } from "@/lib/admin/model";
import { requirePlatformAdmin } from "@/lib/auth/context";

export const metadata = { title: "Admin" };

export default async function AdminOverview() {
  await requirePlatformAdmin();
  const { scope } = await loadRealScope();
  const o = overview(scope);
  const orgName = new Map(scope.orgs.map((w) => [w.id, w.name]));
  return (
    <div className="space-y-6">
      <Tabs current="/admin" />
      <PageTitle title="Overview" description="Real customer businesses only. Demo companies, sample users and projects, and offline test analyses are never counted." />

      <section aria-label="Totals" className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="admin-overview">
        <StatCard label="Businesses" value={o.businesses} testId="stat-businesses" />
        <StatCard label="Registered users" value={o.registeredUsers} testId="stat-users" />
        <StatCard label="Active users" value={o.activeUsers} hint={`Signed in within 30 days`} testId="stat-active" />
        <StatCard label="Projects" value={o.projects} testId="stat-projects" />
        <StatCard label="Items" value={o.items.toLocaleString()} testId="stat-items" />
        <StatCard label="Items analyzed" value={o.ai.analyzedItems.toLocaleString()} hint="Successfully, by the AI service" testId="stat-analyzed" />
        <StatCard label="Analyses waiting" value={o.ai.pending} hint={`${o.ai.failedRuns} failed in total`} testId="stat-pending" />
        <StatCard
          label="AI cost (estimated)"
          value={usd(o.ai.estimatedCostUsd)}
          hint={o.ai.runsWithoutCost ? `${o.ai.runsWithoutCost} AI calls had no cost recorded` : "From recorded token usage"}
          testId="stat-cost"
        />
      </section>
      <p className="text-xs text-stone-500">Active users: {ACTIVE_DEFINITION}</p>

      <section aria-labelledby="revenue-heading" className="rounded-xl border border-stone-200 bg-white p-4 text-sm">
        <h2 id="revenue-heading" className="font-semibold text-stone-900">
          Platform revenue
        </h2>
        <p className="mt-1 text-stone-600" data-testid="revenue-note">
          {NOT_TRACKED}. Payment tracking isn&apos;t enabled and paid plans are switched off, so no revenue is shown. Customer-recorded estate-sale transactions are listed separately under{" "}
          <Link href="/admin/sales-records" className="font-medium text-brand-700 hover:underline">
            Recorded sales
          </Link>{" "}
          — those are the customers&apos; own sales, not EstateAssistant revenue.
        </p>
      </section>

      <section aria-labelledby="stripe-heading" className="space-y-2 rounded-xl border border-stone-200 bg-white p-4 text-sm">
        <h2 id="stripe-heading" className="font-semibold text-stone-900">
          Payments setup
        </h2>
        <p className="text-stone-600">Reads this site&apos;s Stripe prices, usage meter, webhook destination and customer portal through its own key. Nothing is created or charged, and no secrets are shown.</p>
        <StripeSetupCheck />
      </section>

      <section aria-labelledby="activity-heading" className="space-y-2">
        <h2 id="activity-heading" className="text-lg font-semibold text-stone-900">
          Recent activity
        </h2>
        {o.recentActivity.length ? (
          <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white text-sm" data-testid="recent-activity">
            {o.recentActivity.map((a) => (
              <li key={a.id} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 px-4 py-2.5">
                <span className="min-w-0">
                  <Link href={`/admin/businesses/${a.workspace_id}`} className="font-medium text-stone-900 hover:underline">
                    {orgName.get(a.workspace_id)}
                  </Link>
                  <span className="text-stone-600"> · {a.message}</span>
                </span>
                <span className="text-xs text-stone-500">{fmtDateTime(a.created_at)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed border-stone-300 bg-white px-4 py-8 text-center text-sm text-stone-500" data-testid="no-activity">
            No customer activity yet. Real businesses will appear here once they sign up and start projects.
          </p>
        )}
      </section>
    </div>
  );
}
