import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard, SignUpForm } from "@/components/auth/forms";
import { FREE_CTA, FREE_OFFER } from "@/config/plans";
import { getSessionContext } from "@/lib/auth/context";

export const dynamic = "force-dynamic";
export const metadata = { title: FREE_CTA };

export default async function SignUpPage() {
  if (await getSessionContext()) redirect("/dashboard");
  return (
    <AuthCard
      title={FREE_CTA}
      subtitle={FREE_OFFER}
      footer={<>Already have an account? <Link href="/signin" className="font-medium text-brand-700 hover:underline">Sign in</Link></>}
    >
      <SignUpForm />
    </AuthCard>
  );
}
