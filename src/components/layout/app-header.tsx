import Link from "next/link";
import { Settings } from "lucide-react";
import { brand } from "@/config/brand";
import { Logo } from "@/components/brand/logo";

export { Logo };

export function AppHeader({ demoNotice, shortNotice }: { demoNotice?: string | null; shortNotice?: string | null }) {
  return (
    <header className="no-print sticky top-0 z-30 border-b border-stone-200 bg-white/90 backdrop-blur">
      {demoNotice ? (
        <div className="bg-amber-50 px-4 py-1.5 text-center text-xs text-amber-900">
          <span className="hidden sm:inline">{demoNotice}</span>
          <span className="sm:hidden">{shortNotice ?? "Demo mode."}</span>{" "}
          <Link href="/settings" className="font-medium underline underline-offset-2">
            Details
          </Link>
        </div>
      ) : null}
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <Logo href="/" />
        <nav aria-label="Main" className="flex items-center gap-1 text-sm">
          <Link href="/dashboard" className="rounded-lg px-3 py-2 font-medium text-stone-700 hover:bg-stone-100">
            Sales
          </Link>
          <Link href="/settings" className="flex items-center gap-1.5 rounded-lg px-3 py-2 font-medium text-stone-700 hover:bg-stone-100">
            <Settings className="size-4" aria-hidden />
            <span className="hidden sm:inline">Settings</span>
            <span className="sr-only sm:hidden">Settings</span>
          </Link>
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
