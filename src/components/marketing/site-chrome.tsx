import Link from "next/link";
import { brand } from "@/config/brand";
import { Logo } from "@/components/brand/logo";
import { ButtonLink } from "@/components/ui/button";

const LINKS = [
  { href: "/demo", label: "How it works" },
  { href: "/pricing", label: "Pricing" },
  { href: "/contact", label: "Book a demo" },
];

/** The options along the top. `home` = no logo (the logo sits in the middle of the page). */
function SiteNav({ signedIn, home }: { signedIn: boolean; home?: boolean }) {
  const link = "whitespace-nowrap rounded-lg px-3 py-2 font-medium text-stone-700 hover:bg-stone-100";
  return (
    <nav aria-label="Main" className={`flex min-w-0 items-center gap-0.5 text-sm sm:gap-1 ${home ? "w-full flex-wrap justify-center gap-y-2 sm:flex-nowrap sm:justify-start" : ""}`}>
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className={home ? link : `hidden sm:inline-flex ${link}`}>
          {l.label}
        </Link>
      ))}
      <span className={home ? "flex items-center gap-0.5 sm:ml-auto sm:gap-1" : "flex items-center gap-0.5 sm:gap-1"}>
        {signedIn ? (
          <ButtonLink href="/dashboard" size="sm" className="px-2.5 sm:px-3">
            Your sales
          </ButtonLink>
        ) : (
          <>
            <Link href="/signin" className={`${link} px-2 sm:px-3`}>
              Sign in
            </Link>
            <ButtonLink href="/signup" size="sm" className="px-2.5 sm:px-3">
              <span className="sm:hidden">Free trial</span>
              <span className="hidden sm:inline">Start free trial</span>
            </ButtonLink>
          </>
        )}
      </span>
    </nav>
  );
}

export function SiteHeader({ signedIn = false, home = false }: { signedIn?: boolean; home?: boolean }) {
  return (
    <header className={home ? "bg-transparent" : "border-b border-stone-200 bg-white/90 backdrop-blur"}>
      <div className={`mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-4 sm:px-6 ${home ? "min-h-16 py-3 sm:py-0" : "h-16"}`}>
        {home ? null : <Logo href="/" compact />}
        <SiteNav signedIn={signedIn} home={home} />
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-stone-200 bg-white">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-stone-600 sm:flex-row sm:items-start sm:justify-between sm:px-6">
        <div className="max-w-md">
          <Logo href="/" />
          <p className="mt-3 text-xs text-stone-500">{brand.disclaimer}</p>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2">
          <Link href="/demo" className="hover:text-stone-900">How it works</Link>
          <Link href="/pricing" className="hover:text-stone-900">Pricing</Link>
          <Link href="/contact" className="hover:text-stone-900">Book a demo</Link>
          <Link href="/signin" className="hover:text-stone-900">Sign in</Link>
          <Link href="/signup" className="hover:text-stone-900">Start free trial</Link>
        </nav>
      </div>
    </footer>
  );
}
