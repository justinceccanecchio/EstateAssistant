import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("rounded-xl border border-stone-200 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)]", className)} {...props} />;
}

export function CardHeader({ title, description, action, className, as: Tag = "h2" }: { title: ReactNode; description?: ReactNode; action?: ReactNode; className?: string; as?: "h2" | "h3" }) {
  return (
    <div className={cn("flex items-start justify-between gap-3 border-b border-stone-100 px-4 py-3 sm:px-5", className)}>
      <div className="min-w-0">
        <Tag className="text-[15px] font-semibold text-stone-900">{title}</Tag>
        {description ? <p className="mt-0.5 text-sm text-stone-500">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <Card className="h-full px-3 py-3 sm:px-4 sm:py-3.5">
      <p className="text-[11px] font-medium uppercase tracking-wide text-stone-500 sm:text-xs">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-stone-900 sm:text-2xl">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-stone-500">{hint}</p> : null}
    </Card>
  );
}
