import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { reportPendingUsage } from "@/lib/billing/stripe";
import { drainQueue } from "@/lib/services/queue";

export const maxDuration = 300;

/**
 * Background worker tick (Vercel Cron or any scheduler). Picks up queued and
 * crashed jobs. Requires CRON_SECRET in production (Vercel Cron sends it as a
 * bearer token), so strangers can't start paid AI or eBay work.
 */
export async function GET(req: Request) {
  if (!env.cronSecret && process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "CRON_SECRET is not set on this server." }, { status: 503 });
  }
  if (env.cronSecret && req.headers.get("authorization") !== `Bearer ${env.cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const processed = await drainQueue({ deadlineMs: 240_000 });
  // Pay-per-item usage that couldn't reach Stripe earlier is retried here (no-op while billing is off).
  const usageReported = await reportPendingUsage().catch((err) => {
    console.error("usage reporting failed", err);
    return 0;
  });
  return NextResponse.json({ processed, usageReported });
}
