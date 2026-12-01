import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/forms";
import { GoogleSetupForm } from "@/components/auth/google-forms";
import { GOOGLE_PENDING_COOKIE } from "@/lib/auth/constants";
import { getSessionContext } from "@/lib/auth/context";
import { loadPending } from "@/lib/services/google-accounts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Set up your business" };

export default async function GoogleSetupPage() {
  const pending = await loadPending((await cookies()).get(GOOGLE_PENDING_COOKIE)?.value, "setup");
  if (!pending) redirect((await getSessionContext()) ? "/dashboard" : "/signup?google=expired");
  return (
    <AuthCard title="Set up your business" subtitle="One short step before your first project. No payment details needed.">
      <GoogleSetupForm name={pending.name} email={pending.email} />
    </AuthCard>
  );
}
