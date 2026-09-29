import { after } from "next/server";
import { route } from "@/lib/http";
import { queueAnalysis } from "@/lib/services/items";
import { drainQueue } from "@/lib/services/queue";

// The worker keeps running briefly after the response (Vercel: waitUntil).
export const maxDuration = 300;

/**
 * Queue (or retry) AI analysis. Responds immediately; a durable job is
 * processed by the queue worker. Retrying re-uses the same item record.
 */
export const POST = route<{ itemId: string }>({ perm: "capture", write: true }, async ({ ctx, params }) => {
  const { item, alreadyRunning, jobId } = await queueAnalysis(ctx, params.itemId);
  after(() => drainQueue({ deadlineMs: 240_000 }));
  return Response.json({ item, alreadyRunning, jobId }, { status: 202 });
});
