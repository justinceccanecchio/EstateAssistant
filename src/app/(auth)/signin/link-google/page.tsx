import Link from "next/link";
import { cookies } from "next/headers";
import { AuthCard } from "@/components/auth/forms";
import { GoogleLinkConfirm, GoogleLinkForm } from "@/components/auth/google-forms";
import { GOOGLE_PENDING_COOKIE } from "@/lib/auth/constants";
import { getRepo } from "@/lib/db";
import { canDeliverEmail } from "@/lib/email";
import { loadPending } from "@/lib/services/google-accounts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Connect Google" };

export default async function LinkGooglePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { proof } = await searchParams;
  const pending = await loadPending((await cookies()).get(GOOGLE_PENDING_COOKIE)?.value, "link");
  const user = pending?.link_user_id ? await (await getRepo()).getRow("users", pending.link_user_id) : null;
  if (!pending || !user)
    return (
      <AuthCard
        title="Please start again"
        subtitle={proof ? "This link only works in the browser where you chose Continue with Google, before it expires." : "That Google sign-in expired."}
      >
        <Link href="/signin" className="font-medium text-brand-700 hover:underline">
          Go to sign in
        </Link>
      </AuthCard>
    );
  const removesPassword = Boolean(user.password_hash && !user.email_verified_at);
  if (typeof proof === "string")
    return (
      <AuthCard title="Connect Google" subtitle={`Connect your Google sign-in to the EstateAssistant account for ${pending.email}.`}>
        <GoogleLinkConfirm proof={proof} removesPassword={removesPassword} />
      </AuthCard>
    );
  return (
    <AuthCard
      title="You already have an account"
      subtitle={`${pending.email} already has an EstateAssistant account. Show it's yours to connect Google. Your business, projects and plan stay as they are.`}
      footer={
        <Link href="/signin" className="font-medium text-brand-700 hover:underline">
          Sign in another way
        </Link>
      }
    >
      <GoogleLinkForm hasPassword={Boolean(user.password_hash)} removesPassword={removesPassword} canEmail={canDeliverEmail()} />
    </AuthCard>
  );
}
