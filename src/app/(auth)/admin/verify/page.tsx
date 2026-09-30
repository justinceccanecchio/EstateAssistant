import Link from "next/link";
import { AuthCard } from "@/components/auth/forms";
import { ConfirmEmailButton } from "@/components/auth/verify-email";

export const metadata = { title: "Confirm your email" };

export default async function AdminVerifyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { token } = await searchParams;
  if (typeof token !== "string" || !token)
    return (
      <AuthCard title="Link not valid">
        <Link href="/admin/signin" className="font-medium text-brand-700 hover:underline">Go to admin sign-in</Link>
      </AuthCard>
    );
  return (
    <AuthCard title="Confirm your email" subtitle="Press the button to confirm this address belongs to you. Then sign in.">
      <ConfirmEmailButton token={token} admin />
    </AuthCard>
  );
}
