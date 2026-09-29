import { DemoRequestForm } from "@/components/auth/forms";

export const metadata = { title: "Book a demo" };

export default function ContactPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-14 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight text-stone-900">Book a demo</h1>
      <p className="mt-3 text-lg text-stone-600">We&apos;ll walk your team through a real sale—bulk import, estimates, sale-day selling and settlement—and talk through pricing for your volume.</p>
      <div className="mt-8 rounded-2xl border border-stone-200 bg-white p-6 sm:p-8">
        <DemoRequestForm />
      </div>
    </div>
  );
}
