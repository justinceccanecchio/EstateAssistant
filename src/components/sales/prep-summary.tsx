import Link from "next/link";
import { Camera, ListChecks, Printer } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format";
import type { SaleStats } from "@/lib/stats";

/** Where the sale stands in Capture → Review & price → Print & export, and the next useful action. */
export function PrepSummary({ saleId, stats, outdated }: { saleId: string; stats: SaleStats; outdated: number }) {
  const base = `/sales/${saleId}`;
  const next =
    stats.total === 0
      ? { label: "Add your first item", href: `${base}/items/new`, step: 0 }
      : stats.needsReview > 0
        ? { label: `Review ${stats.needsReview} item${stats.needsReview === 1 ? "" : "s"}`, href: `${base}/review`, step: 1 }
        : stats.analyzing > 0
          ? { label: "Add another item while analysis finishes", href: `${base}/items/new`, step: 0 }
          : { label: `Print ${stats.approved} tag${stats.approved === 1 ? "" : "s"}`, href: `${base}/tags`, step: 2 };
  const steps = [
    {
      icon: Camera,
      title: "Capture",
      href: `${base}/items/new`,
      detail: `${stats.total} item${stats.total === 1 ? "" : "s"}${stats.draft ? ` · ${stats.draft} not analyzed` : ""}`,
    },
    {
      icon: ListChecks,
      title: "Review & price",
      href: `${base}/review`,
      detail:
        [stats.needsReview ? `${stats.needsReview} to review` : "Nothing to review", stats.analyzing ? `${stats.analyzing} analyzing` : null, outdated ? `${outdated} outdated price${outdated === 1 ? "" : "s"}` : null]
          .filter(Boolean)
          .join(" · "),
    },
    {
      icon: Printer,
      title: "Print & export",
      href: `${base}/tags`,
      detail: `${stats.approved} approved · ${formatMoney(stats.approvedValue)}`,
    },
  ];
  return (
    <section aria-label="Project progress" className="rounded-xl border border-stone-200 bg-white p-3 sm:p-4" data-testid="prep-summary">
      <ol className="grid gap-2 sm:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.title}>
            <Link
              href={s.href}
              className={cn(
                "flex h-full items-start gap-3 rounded-lg px-3 py-2.5 hover:bg-stone-50",
                next.step === i && "bg-brand-50 ring-1 ring-brand-200 hover:bg-brand-50",
              )}
              aria-current={next.step === i ? "step" : undefined}
            >
              <span className={cn("mt-0.5 grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold", next.step === i ? "bg-brand-600 text-white" : "bg-stone-100 text-stone-600")}>
                {i + 1}
              </span>
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-sm font-semibold text-stone-900">
                  <s.icon className="size-4 text-stone-500" aria-hidden /> {s.title}
                </span>
                <span className="mt-0.5 block text-xs text-stone-600" data-testid={`prep-step-${i}`}>
                  {s.detail}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3">
        <p className="text-sm text-stone-700">
          <span className="font-medium">Next:</span> {next.label}
        </p>
        <ButtonLink href={next.href} size="sm" className="h-10">
          {next.label}
        </ButtonLink>
      </div>
    </section>
  );
}
