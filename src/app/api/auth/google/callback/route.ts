import { cookies } from "next/headers";
import { GOOGLE_FLOW_COOKIE } from "@/lib/auth/constants";
import { decodeFlow, verifyGoogleCallback, type GoogleClaims } from "@/lib/auth/google";
import { resolveGoogleSignIn } from "@/lib/services/google-accounts";
import { applyOutcome, noticePath, redirectTo } from "../responses";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  // Single use, whatever happens next.
  const flow = decodeFlow(jar.get(GOOGLE_FLOW_COOKIE)?.value);
  jar.delete(GOOGLE_FLOW_COOKIE);
  const from = flow?.from ?? "signin";
  const back = (code: Parameters<typeof noticePath>[0]) => redirectTo(noticePath(code, from, flow?.next), url.origin);

  const error = url.searchParams.get("error");
  if (error) {
    if (error !== "access_denied") console.error("[google] sign-in error from Google:", error.slice(0, 80));
    return back(error === "access_denied" ? "canceled" : "provider_error");
  }
  if (!flow || flow.state !== url.searchParams.get("state")) return back("expired");

  let claims: GoogleClaims;
  try {
    claims = await verifyGoogleCallback(url, flow);
  } catch (err) {
    // The reason only: never tokens or codes.
    console.error("[google] sign-in was not accepted:", err instanceof Error ? err.message : "unknown");
    return back("provider_error");
  }

  try {
    const outcome = await resolveGoogleSignIn(claims, flow.next, from === "admin" ? "admin" : "customer", url.origin);
    return redirectTo(await applyOutcome(outcome), url.origin);
  } catch (err) {
    console.error("[google] could not finish sign-in", err);
    return back("provider_error");
  }
}
