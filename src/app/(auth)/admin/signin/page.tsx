import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/forms";
import { AdminSignInForm } from "@/components/auth/admin-forms";
import { GoogleButton, GoogleNotice } from "@/components/auth/google-button";
import { getAdminContext } from "@/lib/auth/context";
import { safeNext } from "@/lib/schemas-auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin sign-in" };

/** Public: reachable before signing in (outside the protected admin layout). */
export default async function AdminSignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const ctx = await getAdminContext();
  if (ctx?.isPlatformAdmin) redirect("/admin");
  const notice = sp.verified ? "Email confirmed. Sign in to open the dashboard." : sp.signedout ? "You're signed out." : null;
  return (
    <AuthCard title="EstateAssistant admin" subtitle="Sign in with your administrator account.">
      {notice ? (
        <p role="status" className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900" data-testid="admin-signin-notice">
          {notice}
        </p>
      ) : null}
      {ctx && !ctx.isPlatformAdmin ? (
        <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">You&apos;re signed in as {ctx.email}, which doesn&apos;t have admin access. Sign in with an administrator account.</p>
      ) : null}
      <GoogleNotice code={sp.google} />
      <GoogleButton next={safeNext(sp.next, "/admin")} from="admin" />
      <AdminSignInForm next={safeNext(sp.next, "/admin")} />
    </AuthCard>
  );
}
