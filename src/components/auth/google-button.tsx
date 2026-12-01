import { Google_Sans } from "next/font/google";
import { googleNotice } from "@/lib/auth/google-notices";
import type { GoogleAudience } from "@/lib/auth/google";
import { isGoogleConfigured } from "@/lib/env";

const googleSans = Google_Sans({ weight: "500", subsets: ["latin"], display: "swap" });

/**
 * Follows Google's sign-in branding (light theme): white fill, 1px #747775 inner
 * stroke, #1F1F1F Google Sans Medium 14/20, the standard-color "G", and 12px / 10px
 * / 12px padding. A plain link, so it works before the page's scripts have loaded.
 */
export function GoogleButton({ next, from }: { next: string; from: GoogleAudience }) {
  if (!isGoogleConfigured()) return null;
  const params = new URLSearchParams({ next, from });
  return (
    <div data-testid="google-sign-in">
      <a
        href={`/api/auth/google/start?${params}`}
        rel="nofollow"
        className={`${googleSans.className} flex w-full items-center justify-center rounded-lg border border-[#747775] bg-[#FFFFFF] px-3 py-2.5 text-sm leading-5 font-medium text-[#1F1F1F] hover:bg-[#F7F8F8] focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 focus-visible:outline-none`}
      >
        <svg className="mr-2.5 size-5 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 16.02-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.29 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
        </svg>
        Continue with Google
      </a>
      <div className="my-5 flex items-center gap-3 text-xs text-stone-500" aria-hidden="true">
        <span className="h-px flex-1 bg-stone-200" />
        or
        <span className="h-px flex-1 bg-stone-200" />
      </div>
    </div>
  );
}

/** The fixed message after a Google sign-in; anything else in the address is ignored. */
export function GoogleNotice({ code }: { code: unknown }) {
  const notice = googleNotice(code);
  if (!notice) return null;
  return (
    <p role={notice.tone === "error" ? "alert" : "status"} data-testid="google-notice" className={`mb-4 rounded-lg px-3 py-2 text-sm ${notice.tone === "error" ? "bg-red-50 text-red-800" : "bg-brand-50 text-stone-800"}`}>
      {notice.text}
    </p>
  );
}
