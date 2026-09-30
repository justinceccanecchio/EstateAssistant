import Link from "next/link";
import { AuthCard } from "@/components/auth/forms";
import { ResetPasswordForm } from "@/components/auth/admin-forms";

export const metadata = { title: "Choose a new password" };

export default async function ResetPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { token } = await searchParams;
  if (typeof token !== "string" || !token)
    return (
      <AuthCard title="Link not valid">
        <Link href="/admin/signin" className="font-medium text-brand-700 hover:underline">Back to sign in</Link>
      </AuthCard>
    );
  return (
    <AuthCard title="Choose a new password">
      <ResetPasswordForm token={token} signinHref="/admin/signin" />
    </AuthCard>
  );
}
