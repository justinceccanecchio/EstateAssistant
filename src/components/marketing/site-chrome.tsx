import Link from "next/link";
import { brand } from "@/config/brand";
import { Logo } from "@/components/brand/logo";
import { ButtonLink } from "@/components/ui/button";

const LINKS = [
  { href: "/demo", label: "How it works" },
  { href: "/pricing", label: "Pricing" },
  { href: "/contact", label: "Book a demo" },
  { href: "/demo-company", label: "Demo company" },
];

/** Marketing-page header: logo (home), section links, and sign-in. */
export function SiteHeader({ signedIn = false }: { signedIn?: boolean }) {
  const link = "whitespace-nowrap rounded-lg px-3 py-2 font-medium text-stone-700 hover:bg-stone-100";
  return (
    <header className="border-b border-stone-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:px-6">
        <Logo href="/" compact />
        <nav aria-label="Main" className="flex min-w-0 items-center gap-0.5 text-sm sm:gap-1">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className={`hidden sm:inline-flex ${link}`}>
              {l.label}
            </Link>
          ))}
          {signedIn ? (
            <Link href="/dashboard" className={`${link} px-2 sm:px-3`}>
              Account
            </Link>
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
        </nav>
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
          <Link href="/demo-company" className="hover:text-stone-900">Demo company</Link>
          <Link href="/signin" className="hover:text-stone-900">Sign in</Link>
          <Link href="/signup" className="hover:text-stone-900">Start free trial</Link>
        </nav>
      </div>
    </footer>
  );
}
