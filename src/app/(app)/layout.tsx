import { AppFooter, AppHeader } from "@/components/layout/app-header";
import { activeAiProvider, isSupabaseConfigured } from "@/lib/env";

// Operator pages always reflect live data and current configuration.
export const dynamic = "force-dynamic";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const notices = [
    !isSupabaseConfigured() ? "Demo mode: data is saved on this computer only" : null,
    activeAiProvider() === "mock" ? "AI analysis is using the offline demo analyzer (no API key)" : null,
  ].filter(Boolean);
  return (
    <>
      <AppHeader demoNotice={notices.length ? `${notices.join(" · ")}.` : null} />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 print:max-w-none print:p-0 sm:px-6 sm:py-8">{children}</main>
      <AppFooter />
    </>
  );
}
