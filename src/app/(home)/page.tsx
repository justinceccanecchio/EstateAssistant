import Link from "next/link";
import { LogoMark } from "@/components/brand/logo";
import { brand } from "@/config/brand";
import { getSessionContext } from "@/lib/auth/context";

export const dynamic = "force-dynamic";

const OPTIONS = [
  { href: "/demo", label: "How it works" },
  { href: "/pricing", label: "Pricing" },
  { href: "/contact", label: "Book a demo" },
  { href: "/demo-company", label: "Demo company" },
];

/** Home: the logo and name, with four options centered beneath. Sign-in stays discreet in the corner. */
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
          {signedIn ? "Account" : "Sign in"}
        </Link>
      </header>
      <main className="flex flex-1 flex-col items-center justify-center px-4 pb-20">
        <h1 className="flex flex-col items-center gap-5 text-center sm:flex-row sm:gap-6">
          <LogoMark size={88} />
          <span className="text-4xl font-semibold tracking-tight text-stone-900 sm:text-6xl">{brand.name}</span>
        </h1>
        <nav aria-label="Get started" className="mt-12 w-full max-w-md sm:max-w-2xl" data-testid="home-options">
          <ul className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 sm:grid-cols-4">
            {OPTIONS.map((o) => (
              <li key={o.href}>
                <Link
                  href={o.href}
                  className="flex h-12 w-full items-center justify-center rounded-xl border border-stone-300 bg-white px-4 text-[15px] font-medium text-stone-800 shadow-sm transition-colors hover:border-brand-500 hover:bg-brand-50 hover:text-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
                >
                  {o.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </main>
    </div>
  );
}
