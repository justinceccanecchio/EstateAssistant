import Link from "next/link";
import { AuthCard, MagicConsume } from "@/components/auth/forms";

export const metadata = { title: "Sign in" };

export default async function MagicPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { token } = await searchParams;
  if (typeof token !== "string" || !token)
    return (
      <AuthCard title="Link not valid">
        <Link href="/signin" className="font-medium text-brand-700 hover:underline">Request a new sign-in link</Link>
      </AuthCard>
    );
  return (
    <AuthCard title="Finish signing in" subtitle="Press the button to sign in on this device.">
      <MagicConsume token={token} />
    </AuthCard>
  );
}
