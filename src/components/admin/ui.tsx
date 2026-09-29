import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export const fmtDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }) : "—");
export const fmtDateTime = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("en-US", { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—");
export const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 });

export type Search = Record<string, string | string[] | undefined>;
export const str = (sp: Search, k: string) => (typeof sp[k] === "string" ? (sp[k] as string).slice(0, 100) : "");
export const num = (sp: Search, k: string) => Math.max(1, Number.parseInt(str(sp, k), 10) || 1);
const validDate = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
export const dates = (sp: Search) => ({ from: validDate(str(sp, "from")), to: validDate(str(sp, "to")) });

export function PageTitle({ title, description, children }: { title: string; description?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">{title}</h1>
        {description ? <p className="mt-1 max-w-3xl text-sm text-stone-600">{description}</p> : null}
      </div>
      {children}
    </div>
  );
}

export function StatCard({ label, value, hint, testId }: { label: string; value: ReactNode; hint?: ReactNode; testId?: string }) {
  return (
    <div className="rounded-xl border border-stone-200 bg-white px-4 py-3">
      <p className="text-xs font-medium uppercase tracking-wide text-stone-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-stone-900" data-testid={testId}>
        {value}
      </p>
      {hint ? <p className="mt-0.5 text-xs text-stone-500">{hint}</p> : null}
    </div>
  );
}

/** GET form so filters live in the URL (shareable, back-button friendly). */
export function Filters({ action, children, values }: { action: string; values: Record<string, string>; children?: ReactNode }) {
  return (
    <form method="get" action={action} className="flex flex-wrap items-end gap-2 rounded-xl border border-stone-200 bg-white p-3" role="search">
      <label className="min-w-0 flex-1 text-sm">
        <span className="mb-1 block text-xs font-medium text-stone-600">Search</span>
        <input name="q" defaultValue={values.q} placeholder="Name or email" className="h-10 w-full min-w-40 rounded-lg border border-stone-300 px-3" />
      </label>
      {children}
      <label className="text-sm">
        <span className="mb-1 block text-xs font-medium text-stone-600">From</span>
        <input type="date" name="from" defaultValue={values.from} className="h-10 rounded-lg border border-stone-300 px-2" />
      </label>
      <label className="text-sm">
        <span className="mb-1 block text-xs font-medium text-stone-600">To</span>
        <input type="date" name="to" defaultValue={values.to} className="h-10 rounded-lg border border-stone-300 px-2" />
      </label>
      <button type="submit" className="h-10 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700">
        Apply
      </button>
      <Link href={action} className="flex h-10 items-center px-2 text-sm text-stone-600 hover:underline">
        Clear
      </Link>
    </form>
  );
}

export function Pager({ base, sp, page, pages, total }: { base: string; sp: Search; page: number; pages: number; total: number }) {
  const href = (p: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && v && k !== "page") q.set(k, v);
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return s ? `${base}?${s}` : base;
  };
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-2 text-sm text-stone-600">
      <span data-testid="result-count">
        {total.toLocaleString()} result{total === 1 ? "" : "s"}
      </span>
      {pages > 1 ? (
        <span className="flex items-center gap-2">
          {page > 1 ? <Link href={href(page - 1)} className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 hover:bg-stone-50">Previous</Link> : null}
          <span className="tabular-nums">
            Page {page} of {pages}
          </span>
          {page < pages ? <Link href={href(page + 1)} className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 hover:bg-stone-50">Next</Link> : null}
        </span>
      ) : null}
    </nav>
  );
}

/** Scrollable table on small screens. */
export function Table({ head, children, empty, testId }: { head: string[]; children: ReactNode; empty?: ReactNode; testId?: string }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
      <table className="w-full min-w-[640px] text-left text-sm" data-testid={testId}>
        <thead className="bg-stone-50 text-xs uppercase tracking-wide text-stone-500">
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="px-3 py-2.5 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">{children}</tbody>
      </table>
      {empty}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-4 py-8 text-center text-sm text-stone-500">{children}</p>;
}

export const td = "px-3 py-2 align-top";
export const NOT_TRACKED = <span className="text-stone-400">Not tracked yet</span>;

export function Tabs({ current }: { current: string }) {
  const tabs = [
    ["/admin", "Overview"],
    ["/admin/businesses", "Businesses"],
    ["/admin/users", "Users"],
    ["/admin/projects", "Projects"],
    ["/admin/ai", "AI usage"],
    ["/admin/sales-records", "Recorded sales"],
    ["/admin/access", "Access & audit"],
  ];
  return (
    <nav aria-label="Admin sections" className="-mx-1 flex gap-1 overflow-x-auto pb-1">
      {tabs.map(([href, label]) => (
        <Link
          key={href}
          href={href}
          aria-current={current === href ? "page" : undefined}
          className={cn("whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium", current === href ? "bg-stone-900 text-white" : "text-stone-700 hover:bg-stone-100")}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
