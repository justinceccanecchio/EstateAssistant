import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard, SignInForm } from "@/components/auth/forms";
import { getSessionContext } from "@/lib/auth/context";
import { isDemoMode } from "@/lib/env";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default async function SignInPage() {
  if (await getSessionContext()) redirect("/dashboard");
  return (
    <AuthCard title="Sign in" subtitle="Welcome back." footer={<>New to EstateAssistant? <Link href="/signup" className="font-medium text-brand-700 hover:underline">Start a free trial</Link></>}>
      <SignInForm demo={isDemoMode()} />
    </AuthCard>
  );
}
