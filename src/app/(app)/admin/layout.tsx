import { requirePlatformAdmin } from "@/lib/auth/context";

export const dynamic = "force-dynamic";

/** Every admin page: verified platform admins only (everyone else gets "not found"). */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requirePlatformAdmin();
  return (
    <div className="space-y-6">
      <p className="inline-flex rounded-md bg-stone-900 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-white">EstateAssistant admin · read-only</p>
      {children}
    </div>
  );
}
