import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { getRequestContext } from "@/lib/auth/context";
import { getRepo } from "@/lib/db";
import { ebayProvider } from "@/lib/comps/providers/ebay";
import { env } from "@/lib/env";
import { handle, readJson } from "@/lib/http";
import { DEFAULT_WORKSPACE_ID } from "@/lib/auth/context";

const Body = z.object({ target: z.enum(["anthropic", "supabase", "ebay"]) });

/**
 * Lightweight live checks. The Anthropic check retrieves model metadata
 * (no tokens used); the eBay check runs one small search.
 */
export async function POST(req: Request) {
  return handle(async () => {
    await getRequestContext();
    const { target } = Body.parse(await readJson(req));
    try {
      if (target === "anthropic") {
        if (!env.anthropicKey) return { ok: false, message: "ANTHROPIC_API_KEY is not set." };
        const client = new Anthropic({ apiKey: env.anthropicKey, timeout: 15_000, maxRetries: 0 });
        const model = await client.models.retrieve(env.anthropicModel);
        return { ok: true, message: `Connected. Model ${model.id} is available.` };
      }
      if (target === "supabase") {
        const repo = await getRepo();
        if (repo.mode !== "supabase") return { ok: false, message: "Supabase is not configured (demo mode)." };
        await repo.getWorkspace(DEFAULT_WORKSPACE_ID);
        return { ok: true, message: "Connected. Tables are reachable." };
      }
      const results = await ebayProvider.search({ terms: ["table lamp"], item: {} as never, limit: 1 });
      return { ok: true, message: `Connected. Test search returned ${results.length} active listing${results.length === 1 ? "" : "s"}.` };
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) return { ok: false, message: "The API key was rejected." };
      if (err instanceof Anthropic.NotFoundError) return { ok: false, message: `Model "${env.anthropicModel}" was not found for this key.` };
      return { ok: false, message: err instanceof Error ? err.message : "Check failed." };
    }
  });
}
