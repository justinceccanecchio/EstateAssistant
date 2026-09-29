import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card } from "@/components/ui/card";
import { SaleForm } from "@/components/sales/sale-form";
import { requirePageContext } from "@/lib/auth/context";

export const metadata = { title: "New project" };

export default async function NewProjectPage() {
  await requirePageContext("manage_sales");
  return (
    <div className="mx-auto max-w-xl">
      <Link href="/dashboard" className="mb-4 inline-flex items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
        <ArrowLeft className="size-4" aria-hidden /> Projects
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Start a project</h1>
      <p className="mt-1 text-sm text-stone-600">Just a name to begin. Next you&apos;ll upload photos.</p>
      <Card className="mt-6 p-5 sm:p-6">
        <SaleForm />
      </Card>
    </div>
  );
}
