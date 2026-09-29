import Link from "next/link";
import { LogoMark } from "@/components/brand/logo";
import { brand } from "@/config/brand";
import { getSessionContext } from "@/lib/auth/context";

export const dynamic = "force-dynamic";

const button = "flex h-12 w-full items-center justify-center rounded-xl px-6 text-[15px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 sm:w-auto sm:min-w-44";

/** Home: logo, name, one line about the service, and two ways in. Account access stays in the corner. */
export default async function HomePage() {
  const signedIn = Boolean(await getSessionContext());
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-14 items-center justify-end px-4 sm:px-6">
        <Link
          href={signedIn ? "/dashboard" : "/signin"}
          className="rounded-lg px-3 py-2 text-sm text-stone-600 hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
          data-testid="home-account-link"
        >
          {signedIn ? "Your projects" : "Sign in"}
        </Link>
      </header>
      <main className="flex flex-1 flex-col items-center justify-center px-4 pb-20 text-center">
        <h1 className="flex flex-col items-center gap-5 sm:flex-row sm:gap-6">
          <LogoMark size={88} />
          <span className="text-4xl font-semibold tracking-tight text-stone-900 sm:text-6xl">{brand.name}</span>
        </h1>
        <p className="mt-6 max-w-md text-lg text-stone-600" data-testid="home-description">
          Upload your item photos. Get organized descriptions and suggested estate-sale prices.
        </p>
        <nav aria-label="Get started" className="mt-10 flex w-full max-w-sm flex-col gap-3 sm:max-w-none sm:flex-row sm:justify-center" data-testid="home-options">
          <Link href="/projects/new" className={`${button} bg-brand-600 text-white shadow-sm hover:bg-brand-700`}>
            Start a project
          </Link>
          <Link href="/how-it-works" className={`${button} border border-stone-300 bg-white text-stone-800 hover:border-brand-500 hover:bg-brand-50`}>
            How it works
          </Link>
        </nav>
      </main>
    </div>
  );
}
