import Link from "next/link";
import { AcceptInviteForm, AuthCard } from "@/components/auth/forms";
import { GoogleButton } from "@/components/auth/google-button";
import { getSessionContext } from "@/lib/auth/context";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { lookupInvite } from "@/lib/services/accounts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Join your team" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await lookupInvite(token);
  if (!found)
    return (
      <AuthCard title="This invite isn't valid anymore" subtitle="It may have expired or already been used. Ask your team's owner or admin to send a new one.">
        <Link href="/signin" className="font-medium text-brand-700 hover:underline">Go to sign in</Link>
      </AuthCard>
    );
  const ctx = await getSessionContext();
  return (
    <AuthCard title={`Join ${found.company.name}`} subtitle={`You've been invited as ${ROLE_LABELS[found.invite.role]}.`}>
      {ctx ? null : <GoogleButton next={`/invite/${token}`} from="signin" />}
      <AcceptInviteForm token={token} email={found.invite.email} signedInAs={ctx?.email ?? null} />
    </AuthCard>
  );
}
