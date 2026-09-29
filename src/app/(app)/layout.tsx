import Link from "next/link";
import { AppFooter, AppHeader, type NavLink } from "@/components/layout/app-header";
import { SendVerificationButton } from "@/components/auth/verify-email";
import { ExitDemoButton } from "@/components/layout/exit-demo";
import { isApprovedAdminEmail } from "@/lib/admin/access";
import { canDeliverEmail } from "@/lib/email";
import { NavigationGuardProvider } from "@/components/navigation-guard";
import { getCompany, requirePageContext } from "@/lib/auth/context";
import { can, ROLE_LABELS } from "@/lib/auth/permissions";
import { FREE_LIMIT_MESSAGE } from "@/config/plans";
import { accessState, freeItemUsage, isFreeStart } from "@/lib/billing/entitlements";
import { activeAiProvider, billingEnabled, isSupabaseConfigured } from "@/lib/env";
import { companiesFor } from "@/lib/services/accounts";

// Operator pages always reflect live data and current configuration.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requirePageContext();
  const [company, companies] = await Promise.all([getCompany(ctx.workspaceId), companiesFor(ctx.userId!)]);
  const access = accessState(company);
  // Free-item notices only exist when billing is on (it is suspended for this release).
  const free = billingEnabled() && isFreeStart(company) && !company.is_demo ? await freeItemUsage(company.id) : null;
  const isOwner = can(ctx.role, "billing");
  // An approved administrator who hasn't confirmed their email yet: access stays off until they do.
  const adminPending = !ctx.isPlatformAdmin && !ctx.emailVerified && ctx.email ? await isApprovedAdminEmail(ctx.email) : false;

  const nav: NavLink[] = [{ href: "/dashboard", label: "Projects" }];
  if (can(ctx.role, "members")) nav.push({ href: "/team", label: "Team" });
  if (can(ctx.role, "billing") && billingEnabled()) nav.push({ href: "/billing", label: "Billing" });
  if (can(ctx.role, "company_settings")) nav.push({ href: "/settings", label: "Settings" });
  if (ctx.isPlatformAdmin) nav.push({ href: "/admin", label: "Admin" });

  const ai = activeAiProvider();
  const demoBits = [
    ai === "none" ? "AI analysis is not set up yet: you can upload and organize photos, but analysis needs an API key" : null,
    ai === "mock" ? "Test analyzer: results are placeholders, not real AI" : null,
    !isSupabaseConfigured() ? "Local mode: data is saved on this computer only" : null,
  ].filter(Boolean);
  let notice: React.ReactNode = null;
  let tone: "amber" | "red" = "amber";
  if (!access.writable) {
    tone = "red";
    notice = (
      <>
        {access.message}{" "}
        {can(ctx.role, "billing") ? (
          <Link href="/billing" className="font-medium underline underline-offset-2">
            Go to Billing
          </Link>
        ) : (
          "Ask your company's owner to update billing."
        )}
      </>
    );
  } else if (adminPending) {
    notice = (
      <span data-testid="admin-pending-notice">
        Your EstateAssistant admin access turns on after you confirm your email.{" "}
        {canDeliverEmail() ? <SendVerificationButton /> : "Email isn't set up on this server yet, so it can't be confirmed."}
      </span>
    );
  } else if (free && free.used >= free.limit) {
    tone = "red";
    notice = (
      <span data-testid="free-limit-notice">
        {isOwner ? FREE_LIMIT_MESSAGE : "You’ve used your 25 free items. Ask your company owner to choose a plan to continue."}{" "}
        {isOwner ? (
          <Link href="/billing#choose-plan" className="ml-1 inline-flex items-center rounded-md bg-red-700 px-2.5 py-1 font-semibold text-white hover:bg-red-800">
            Choose a plan
          </Link>
        ) : null}
      </span>
    );
  } else if (free) {
    notice = (
      <span data-testid="free-usage">
        {free.used} of {free.limit} free items used.{" "}
        {isOwner ? (
          <Link href="/billing" className="font-medium underline underline-offset-2">
            Plans
          </Link>
        ) : null}
      </span>
    );
  } else if (access.message) {
    notice = (
      <>
        {access.message}{" "}
        {can(ctx.role, "billing") ? (
          <Link href="/billing" className="font-medium underline underline-offset-2">
            Choose a plan
          </Link>
        ) : null}
      </>
    );
  } else if (demoBits.length) {
    notice = `${demoBits.join(" · ")}.`;
  }

  return (
    <NavigationGuardProvider>
      {company.is_demo ? (
        <div className="no-print sticky top-0 z-40 bg-violet-700 px-4 py-2 text-center text-sm text-white" role="note" data-testid="demo-indicator">
          <span className="font-semibold">Demo company — sample data.</span> <span className="hidden sm:inline">Nothing here is real business activity or counts toward a real company.</span>{" "}
          <ExitDemoButton className="ml-1 text-white" />
        </div>
      ) : null}
      <AppHeader
        notice={notice}
        noticeTone={tone}
        nav={nav}
        account={{ name: ctx.name ?? "", email: ctx.email ?? "", roleLabel: ROLE_LABELS[ctx.role], company: { id: company.id, name: company.name }, companies, isDemo: company.is_demo }}
      />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 print:max-w-none print:p-0 sm:px-6 sm:py-8">{children}</main>
      <AppFooter />
    </NavigationGuardProvider>
  );
}
