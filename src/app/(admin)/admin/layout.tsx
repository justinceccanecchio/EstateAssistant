import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { AdminSignOut } from "@/components/admin/sign-out";
import { requirePlatformAdmin } from "@/lib/auth/context";

export const dynamic = "force-dynamic";

/**
 * Every dashboard page: verified platform admins only. Signed out →
 * /admin/signin (which lives outside this layout, so there's no redirect loop);
 * signed in without access → "not found". No customer company is needed.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requirePlatformAdmin();
  return (
    <div className="flex min-h-full flex-col bg-canvas">
      <header className="border-b border-stone-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <Logo href="/" compact />
            <span className="hidden rounded-md bg-stone-900 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-white sm:inline">Admin</span>
          </div>
          <div className="flex min-w-0 items-center gap-1 text-sm">
            <span className="hidden truncate text-stone-600 md:inline" data-testid="admin-identity">
              {ctx.email}
            </span>
            {ctx.hasCompany ? (
              <Link href="/dashboard" className="whitespace-nowrap rounded-lg px-3 py-2 text-stone-700 hover:bg-stone-100">
                Your projects
              </Link>
            ) : null}
            <AdminSignOut />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        <p className="inline-flex rounded-md bg-stone-900 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-white">EstateAssistant admin · read-only</p>
        {children}
      </main>
    </div>
  );
}
