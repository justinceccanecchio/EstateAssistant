import { cookies } from "next/headers";
import { GOOGLE_FLOW_COOKIE } from "@/lib/auth/constants";
import { beginGoogleSignIn, defaultNext, encodeFlow, isGoogleConfigured, type GoogleAudience } from "@/lib/auth/google";
import { cookieOpts } from "@/lib/auth/session";
import { safeNext } from "@/lib/schemas-auth";
import { noticePath, redirectTo } from "../responses";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const param = url.searchParams.get("from");
  const from: GoogleAudience = param === "admin" || param === "signup" ? param : "signin";
  const next = safeNext(url.searchParams.get("next"), defaultNext(from));
  if (!isGoogleConfigured()) return redirectTo(noticePath("unavailable", from, next), url.origin);
  try {
    const { url: google, flow } = await beginGoogleSignIn(url.origin, next, from);
    (await cookies()).set(GOOGLE_FLOW_COOKIE, encodeFlow(flow), cookieOpts(new Date(Date.now() + 10 * 60_000)));
    return redirectTo(google, url.origin);
  } catch (err) {
    console.error("[google] could not start sign-in", err instanceof Error ? err.message : "unknown");
    return redirectTo(noticePath("provider_error", from, next), url.origin);
  }
}
