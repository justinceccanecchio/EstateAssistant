import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard, SignUpForm } from "@/components/auth/forms";
import { PLANS, TRIAL_DAYS } from "@/config/plans";
import { getSessionContext } from "@/lib/auth/context";

export const dynamic = "force-dynamic";
export const metadata = { title: "Start your free trial" };

export default async function SignUpPage() {
  if (await getSessionContext()) redirect("/dashboard");
  return (
    <AuthCard
      title="Start your free trial"
      subtitle={`${TRIAL_DAYS} days, ${PLANS.trial.itemsPerPeriod} AI-analyzed items, up to ${PLANS.trial.seats} team members. No card needed.`}
      footer={<>Already have an account? <Link href="/signin" className="font-medium text-brand-700 hover:underline">Sign in</Link></>}
    >
      <SignUpForm />
    </AuthCard>
  );
}
