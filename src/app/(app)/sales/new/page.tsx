import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card } from "@/components/ui/card";
import { SaleForm } from "@/components/sales/sale-form";

export const metadata = { title: "New sale" };

export default function NewSalePage() {
  return (
    <div className="mx-auto max-w-xl">
      <Link href="/dashboard" className="mb-4 inline-flex items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
        <ArrowLeft className="size-4" aria-hidden /> Sales
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight text-stone-900">New estate sale</h1>
      <p className="mt-1 text-sm text-stone-600">Only the name is required. You can add details later.</p>
      <Card className="mt-6 p-5 sm:p-6">
        <SaleForm />
      </Card>
    </div>
  );
}
