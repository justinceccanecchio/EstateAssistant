import Link from "next/link";
import { AuthCard } from "@/components/auth/forms";
import { ForgotPasswordForm } from "@/components/auth/admin-forms";

export const metadata = { title: "Reset your password" };

export default function ForgotPage() {
  return (
    <AuthCard title="Reset your password" subtitle="We'll email you a link to choose a new one." footer={<Link href="/admin/signin" className="font-medium text-brand-700 hover:underline">Back to sign in</Link>}>
      <ForgotPasswordForm audience="admin" />
    </AuthCard>
  );
}
