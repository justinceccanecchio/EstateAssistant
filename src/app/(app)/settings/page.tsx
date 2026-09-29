import { CheckCircle2, CircleSlash, FlaskConical, Hand } from "lucide-react";
import { brand } from "@/config/brand";
import Link from "next/link";
import { CheckButton, SimulateFailures } from "@/components/settings/settings-client";
import { CompanySettings } from "@/components/settings/company-settings";
import { DEFAULT_COMMISSION_PCT } from "@/config/estimates";
import { resolveAssumptions } from "@/lib/estimates";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { getCompany, requirePageContext } from "@/lib/auth/context";
import { integrationStatuses } from "@/lib/integrations";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings" };

const TONE = { connected: "green", configured: "green", missing: "neutral", demo: "amber", manual: "blue" } as const;

export default async function SettingsPage() {
  const ctx = await requirePageContext("company_settings");
  const workspace = await getCompany(ctx.workspaceId);
  const statuses = integrationStatuses();

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Settings</h1>
        <p className="mt-1 text-sm text-stone-600">Company defaults, integrations and prototype status. Secret values are never shown.</p>
      </div>

      <CompanySettings
        name={workspace.name}
        commissionPct={workspace.settings.commission_pct ?? DEFAULT_COMMISSION_PCT}
        fees={workspace.settings.default_fees ?? []}
        assumptions={resolveAssumptions(workspace.settings.assumptions)}
        reportIntro={workspace.settings.report_intro ?? ""}
        reportMethodology={workspace.settings.report_methodology ?? ""}
      />

      <section aria-labelledby="int-heading" className="space-y-3">
        <h2 id="int-heading" className="text-lg font-semibold text-stone-900">
          Integrations
        </h2>
        {statuses.map((s) => (
          <Card key={s.id} className="p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="font-semibold text-stone-900">{s.name}</h3>
              <Badge tone={TONE[s.state]}>
                {s.state === "configured" || s.state === "connected" ? (
                  <CheckCircle2 className="size-3.5" aria-hidden />
                ) : s.state === "manual" ? (
                  <Hand className="size-3.5" aria-hidden />
                ) : (
                  <CircleSlash className="size-3.5" aria-hidden />
                )}
                {s.stateLabel}
              </Badge>
            </div>
            <p className="mt-1 text-sm text-stone-700">{s.enables}</p>
            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-stone-500">
              {s.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
            {s.checkable ? (
              <div className="mt-3">
                <CheckButton target={s.id as "anthropic" | "supabase" | "ebay"} />
              </div>
            ) : null}
          </Card>
        ))}
        <p className="text-xs text-stone-500">Configure integrations with environment variables (see .env.example and the README), then restart the app.</p>
      </section>

      <section aria-labelledby="test-heading">
        <Card>
          <CardHeader title={<span className="inline-flex items-center gap-2"><FlaskConical className="size-4 text-stone-500" aria-hidden /> Testing tools</span>} description="For demonstrating failure handling." />
          <div className="space-y-4 p-4 sm:p-5">
            <div>
              <p className="mb-2 text-sm font-medium text-stone-800">Simulate AI failure</p>
              <SimulateFailures current={workspace.settings.simulate_ai_failures ?? 0} />
              <p className="mt-2 text-xs text-stone-500">Photos and items stay saved; the item shows “Analysis failed” with a Retry button. Retrying updates the same item.</p>
            </div>
            <div className="border-t border-stone-100 pt-4">
              <p className="mb-2 text-sm font-medium text-stone-800">Demo company</p>
              <Link href="/demo-company" className="text-sm font-medium text-brand-700 hover:underline">
                Explore the separate demo company
              </Link>
              <p className="mt-2 text-xs text-stone-500">Sample data lives in its own company and never mixes with yours. Exit the demo to come back here.</p>
            </div>
          </div>
        </Card>
      </section>

      <p className="text-xs text-stone-500">{brand.disclaimer}</p>
    </div>
  );
}
