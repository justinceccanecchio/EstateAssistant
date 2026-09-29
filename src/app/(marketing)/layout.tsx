import { SiteFooter, SiteHeader } from "@/components/marketing/site-chrome";
import { getSessionContext } from "@/lib/auth/context";

export default async function MarketingLayout({ children }: { children: React.ReactNode }) {
  const signedIn = Boolean(await getSessionContext());
  return (
    <div className="flex min-h-full flex-col bg-canvas">
      <SiteHeader signedIn={signedIn} />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  );
}
