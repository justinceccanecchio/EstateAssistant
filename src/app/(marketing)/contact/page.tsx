import { DemoRequestForm } from "@/components/auth/forms";

export const metadata = { title: "Contact" };

export default function ContactPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-14 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight text-stone-900">Contact us</h1>
      <p className="mt-3 text-lg text-stone-600">Questions, feedback, or need help with a project? Send us a note and we&apos;ll get back to you.</p>
      <div className="mt-8 rounded-2xl border border-stone-200 bg-white p-6 sm:p-8">
        <DemoRequestForm />
      </div>
    </div>
  );
}
