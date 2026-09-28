import { SearchX } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export default function NotFound() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16">
      <EmptyState icon={<SearchX className="size-6" aria-hidden />} title="Not found" action={<ButtonLink href="/dashboard">Go to sales</ButtonLink>}>
        This sale or item doesn&apos;t exist, or it was deleted.
      </EmptyState>
    </main>
  );
}
