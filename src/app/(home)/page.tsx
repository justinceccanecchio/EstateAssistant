import { LogoMark } from "@/components/brand/logo";
import { SiteHeader } from "@/components/marketing/site-chrome";
import { brand } from "@/config/brand";
import { getSessionContext } from "@/lib/auth/context";

export const dynamic = "force-dynamic";

/** Home: the name and logo in the middle, the options along the top. */
export default async function HomePage() {
  const signedIn = Boolean(await getSessionContext());
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <SiteHeader signedIn={signedIn} home />
      <main className="flex flex-1 items-center justify-center px-4 pb-16">
        <h1 className="flex flex-col items-center gap-5 text-center sm:flex-row sm:gap-6">
          <LogoMark size={88} />
          <span className="text-4xl font-semibold tracking-tight text-stone-900 sm:text-6xl">{brand.name}</span>
        </h1>
      </main>
    </div>
  );
}
