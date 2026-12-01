import { TeamManager } from "@/components/team/team-manager";
import { getCompany, requirePageContext } from "@/lib/auth/context";
import { ROLE_DESCRIPTIONS } from "@/lib/auth/permissions";
import { planName, seatUsage } from "@/lib/billing/entitlements";
import { listMembers, listPendingInvites } from "@/lib/services/accounts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Team" };

export default async function TeamPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requirePageContext("members");
  const { review } = await searchParams;
  const company = await getCompany(ctx.workspaceId);
  const [members, invites, seats] = await Promise.all([listMembers(company.id), listPendingInvites(company.id), seatUsage(company)]);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Team</h1>
        <p className="mt-1 text-sm text-stone-600">Who can work on {company.name}&apos;s sales, and what they can do.</p>
      </div>
      {review === "access" ? (
        <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950" data-testid="review-access">
          Your account is secured. Please check who else has access: anyone added before you connected Google stays on the team until you remove them. Remove people or invites you don&apos;t recognize.
        </p>
      ) : null}
      <TeamManager
        me={{ userId: ctx.userId!, role: ctx.role }}
        members={members}
        invites={invites.map((i) => ({ id: i.id, email: i.email, role: i.role, expires_at: i.expires_at }))}
        seats={seats}
        descriptions={ROLE_DESCRIPTIONS}
        planName={planName(company)}
      />
    </div>
  );
}
