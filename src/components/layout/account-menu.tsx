"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Building2, Check, ChevronDown, LogOut } from "lucide-react";
import { api } from "@/lib/client/api";

export interface AccountMenuProps {
  name: string;
  email: string;
  roleLabel: string;
  company: { id: string; name: string };
  companies: { id: string; name: string; role: string }[];
  /** Section links shown in the menu on small screens. */
  links?: { href: string; label: string }[];
  /** In the demo company, the menu offers Exit demo instead of Sign out. */
  isDemo?: boolean;
}

export function AccountMenu({ name, email, roleLabel, company, companies, links = [], isDemo = false }: AccountMenuProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function post(url: string, json?: unknown) {
    setBusy(true);
    try {
      const res = await api<{ redirect?: string }>(url, { method: "POST", json: json ?? {} });
      router.push(res.redirect ?? "/dashboard");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="group relative">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-stone-100 [&::-webkit-details-marker]:hidden" aria-label="Account and company">
        <Building2 className="size-4 text-stone-500" aria-hidden />
        <span className="hidden max-w-44 truncate font-medium text-stone-800 md:inline" data-testid="current-company">
          {company.name}
        </span>
        <ChevronDown className="size-4 text-stone-400 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="absolute right-0 z-40 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-stone-200 bg-white p-2 shadow-lg">
        <div className="px-3 py-2">
          <p className="truncate text-sm font-semibold text-stone-900">{name}</p>
          <p className="truncate text-xs text-stone-500">{email}</p>
          <p className="mt-1 text-xs text-stone-600">
            {roleLabel} at {company.name}
          </p>
        </div>
        {links.length ? (
          <div className="border-t border-stone-100 py-1 md:hidden">
            {links.map((l) => (
              <Link key={l.href} href={l.href} className="block rounded-lg px-3 py-2 text-sm text-stone-700 hover:bg-stone-50">
                {l.label}
              </Link>
            ))}
          </div>
        ) : null}
        {companies.length > 1 ? (
          <div className="border-t border-stone-100 py-1">
            <p className="px-3 pb-1 pt-2 text-xs font-medium uppercase tracking-wide text-stone-500">Switch company</p>
            {companies.map((c) => (
              <button
                key={c.id}
                type="button"
                disabled={busy || c.id === company.id}
                onClick={() => post("/api/auth/switch", { orgId: c.id })}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-stone-50 disabled:cursor-default"
              >
                <span className="truncate">{c.name}</span>
                {c.id === company.id ? <Check className="size-4 text-brand-600" aria-label="Current" /> : null}
              </button>
            ))}
          </div>
        ) : null}
        <div className="border-t border-stone-100 pt-1">
          <button type="button" disabled={busy} onClick={() => post(isDemo ? "/api/auth/demo/exit" : "/api/auth/signout")} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-stone-700 hover:bg-stone-50">
            <LogOut className="size-4" aria-hidden /> {isDemo ? "Exit demo" : "Sign out"}
          </button>
        </div>
      </div>
    </details>
  );
}
