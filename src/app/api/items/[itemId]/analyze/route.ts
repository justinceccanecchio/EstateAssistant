import { after } from "next/server";
import { getRequestContext } from "@/lib/auth/context";
import { handle } from "@/lib/http";
import { queueAnalysis, runAnalysis } from "@/lib/services/items";

// Analysis continues after the response is sent (Vercel: waitUntil).
export const maxDuration = 300;

/**
 * Start (or retry) AI analysis. Responds immediately; the item shows
 * "Analyzing" until the background run finishes. Retrying re-uses the same
 * item record — it never creates a new one.
 */
export async function POST(_req: Request, ctx: RouteContext<"/api/items/[itemId]/analyze">) {
  return handle(async () => {
    const { itemId } = await ctx.params;
    const { runId, alreadyRunning, item } = await queueAnalysis(await getRequestContext(), itemId);
    if (!alreadyRunning) {
      after(() => runAnalysis(itemId, runId));
    }
    return Response.json({ item, runId, alreadyRunning }, { status: 202 });
  });
}
