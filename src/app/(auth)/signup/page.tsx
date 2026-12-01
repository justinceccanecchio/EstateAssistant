import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard, SignUpForm } from "@/components/auth/forms";
import { GoogleButton, GoogleNotice } from "@/components/auth/google-button";
import { getSessionContext } from "@/lib/auth/context";
import { safeNext } from "@/lib/schemas-auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Create your account" };

export default async function SignUpPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const next = safeNext(sp.next, "/projects/new");
  if (await getSessionContext()) redirect(next);
  return (
    <AuthCard
      title="Create your account"
      subtitle="Set up your business account, then start your first project. No payment details needed."
      footer={
        <>
          Already have an account?{" "}
          <Link href={`/signin?next=${encodeURIComponent(next)}`} className="font-medium text-brand-700 hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <GoogleNotice code={sp.google} />
      <GoogleButton next={next} from="signup" />
      <SignUpForm next={next} />
    </AuthCard>
  );
}
