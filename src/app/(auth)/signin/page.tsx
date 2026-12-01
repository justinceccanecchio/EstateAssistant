import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard, SignInForm } from "@/components/auth/forms";
import { GoogleButton, GoogleNotice } from "@/components/auth/google-button";
import { getSessionContext } from "@/lib/auth/context";
import { safeNext } from "@/lib/schemas-auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  if (await getSessionContext()) redirect(next);
  return (
    <AuthCard
      title="Sign in"
      subtitle={next.startsWith("/projects/new") ? "Sign in to start your project." : "Welcome back."}
      footer={
        <>
          New to EstateAssistant?{" "}
          <Link href={`/signup?next=${encodeURIComponent(next === "/dashboard" ? "/projects/new" : next)}`} className="font-medium text-brand-700 hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <GoogleNotice code={sp.google} />
      <GoogleButton next={next} from="signin" />
      <SignInForm next={next} />
    </AuthCard>
  );
}
