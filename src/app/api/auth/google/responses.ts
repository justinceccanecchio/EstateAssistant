import "server-only";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { GOOGLE_PENDING_COOKIE } from "@/lib/auth/constants";
import { type GoogleAudience } from "@/lib/auth/google";
import type { GoogleNoticeCode } from "@/lib/auth/google-notices";
import { cookieOpts, endSession, startSession } from "@/lib/auth/session";
import type { GoogleOutcome } from "@/lib/services/google-accounts";

/** The sign-in page to come back to with a notice. */
export function noticePath(code: GoogleNoticeCode, from: GoogleAudience, next?: string) {
  const page = from === "admin" || code.startsWith("admin_") ? "/admin/signin" : from === "signup" ? "/signup" : "/signin";
  const params = new URLSearchParams({ google: code });
  if (next) params.set("next", next);
  return `${page}?${params}`;
}

/** Act on an outcome: start the session or remember the waiting sign-in. Returns where to go next. */
export async function applyOutcome(outcome: GoogleOutcome): Promise<string> {
  const jar = await cookies();
  if (outcome.kind === "notice") return noticePath(outcome.code, outcome.audience === "admin" ? "admin" : "signin");
  if (outcome.kind === "pending") {
    jar.set(GOOGLE_PENDING_COOKIE, outcome.token, cookieOpts(new Date(outcome.expiresAt)));
    return outcome.redirect;
  }
  // Never carry on someone else's session in this browser.
  await endSession();
  await startSession(outcome.userId, outcome.orgId);
  jar.delete(GOOGLE_PENDING_COOKIE);
  return outcome.redirect;
}

export const redirectTo = (path: string, origin: string) => NextResponse.redirect(new URL(path, origin), 303);
