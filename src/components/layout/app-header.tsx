import Link from "next/link";
import { brand } from "@/config/brand";
import { Logo } from "@/components/brand/logo";
import { AccountMenu, type AccountMenuProps } from "./account-menu";

export { Logo };

export interface NavLink {
  href: string;
  label: string;
}

export function AppHeader({ notice, noticeTone = "amber", nav, account }: { notice?: React.ReactNode; noticeTone?: "amber" | "red"; nav: NavLink[]; account: AccountMenuProps }) {
  return (
    <header className="no-print sticky top-0 z-30 border-b border-stone-200 bg-white/90 backdrop-blur">
      {notice ? (
        <div className={noticeTone === "red" ? "bg-red-50 px-4 py-1.5 text-center text-xs text-red-900" : "bg-amber-50 px-4 py-1.5 text-center text-xs text-amber-900"} data-testid="app-notice">
          {notice}
        </div>
      ) : null}
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
        <Logo href="/dashboard" />
        <nav aria-label="Main" className="flex min-w-0 items-center gap-0.5 text-sm">
          {nav.map((n, i) => (
            // On phones only "Sales" stays in the bar; the rest live in the account menu.
            <Link key={n.href} href={n.href} className={`whitespace-nowrap rounded-lg px-2.5 py-2 font-medium text-stone-700 hover:bg-stone-100 sm:px-3 ${i > 0 ? "hidden md:inline-flex" : ""}`}>
              {n.label}
            </Link>
          ))}
          <AccountMenu {...account} links={nav.slice(1)} />
        </nav>
      </div>
    </header>
  );
}

export function AppFooter() {
  return (
    <footer className="no-print mx-auto mt-auto w-full max-w-7xl px-4 pb-24 pt-10 text-xs text-stone-500 sm:px-6 sm:pb-8">{brand.disclaimer}</footer>
  );
}
