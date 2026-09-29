import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { drainQueue } from "@/lib/services/queue";

export const maxDuration = 300;

/**
 * Background worker tick (Vercel Cron or any scheduler). Picks up queued and
 * crashed jobs. Protected by CRON_SECRET when set.
 */
export async function GET(req: Request) {
  if (env.cronSecret && req.headers.get("authorization") !== `Bearer ${env.cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const processed = await drainQueue({ deadlineMs: 270_000 });
  return NextResponse.json({ processed });
}
