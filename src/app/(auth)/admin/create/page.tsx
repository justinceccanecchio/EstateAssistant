import Link from "next/link";
import { AuthCard } from "@/components/auth/forms";
import { AdminCreateForm } from "@/components/auth/admin-forms";
import { canDeliverEmail } from "@/lib/email";

export const dynamic = "force-dynamic";
export const metadata = { title: "Create admin account" };

export default function AdminCreatePage() {
  return (
    <AuthCard
      title="Create admin account"
      subtitle="For approved EstateAssistant administrators. No company or project needed. You'll confirm your email before you can sign in."
      footer={
        <>
          Already have an account?{" "}
          <Link href="/admin/signin" className="font-medium text-brand-700 hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      {!canDeliverEmail() ? (
        <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="email-setup-needed">
          Email isn&apos;t set up on this server yet, so confirmation links can&apos;t be sent and admin access can&apos;t be turned on until it is.
        </p>
      ) : null}
      <AdminCreateForm />
    </AuthCard>
  );
}
