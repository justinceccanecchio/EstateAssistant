import { AppFooter, AppHeader } from "@/components/layout/app-header";
import { NavigationGuardProvider } from "@/components/navigation-guard";
import { activeAiProvider, isSupabaseConfigured } from "@/lib/env";

// Operator pages always reflect live data and current configuration.
export const dynamic = "force-dynamic";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const localOnly = !isSupabaseConfigured();
  const noVision = activeAiProvider() === "mock";
  const notices = [localOnly ? "Demo mode: data is saved on this computer only" : null, noVision ? "photo recognition is off (photos are saved but not read)" : null].filter(Boolean);
  const short = noVision ? "Demo: photos aren't read automatically" : localOnly ? "Demo: data saved on this computer only" : null;
  return (
    <NavigationGuardProvider>
      <AppHeader demoNotice={notices.length ? `${notices.join(" · ")}.` : null} shortNotice={short} />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 print:max-w-none print:p-0 sm:px-6 sm:py-8">{children}</main>
      <AppFooter />
    </NavigationGuardProvider>
  );
}
