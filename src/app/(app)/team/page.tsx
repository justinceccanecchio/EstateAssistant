import { TeamManager } from "@/components/team/team-manager";
import { getCompany, requirePageContext } from "@/lib/auth/context";
import { ROLE_DESCRIPTIONS } from "@/lib/auth/permissions";
import { planFor, seatUsage } from "@/lib/billing/entitlements";
import { listMembers, listPendingInvites } from "@/lib/services/accounts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Team" };

export default async function TeamPage() {
  const ctx = await requirePageContext("members");
  const company = await getCompany(ctx.workspaceId);
  const [members, invites, seats] = await Promise.all([listMembers(company.id), listPendingInvites(company.id), seatUsage(company)]);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Team</h1>
        <p className="mt-1 text-sm text-stone-600">Who can work on {company.name}&apos;s sales, and what they can do.</p>
      </div>
      <TeamManager
        me={{ userId: ctx.userId!, role: ctx.role }}
        members={members}
        invites={invites.map((i) => ({ id: i.id, email: i.email, role: i.role, expires_at: i.expires_at }))}
        seats={seats}
        descriptions={ROLE_DESCRIPTIONS}
        planName={planFor(company).name}
      />
    </div>
  );
}
