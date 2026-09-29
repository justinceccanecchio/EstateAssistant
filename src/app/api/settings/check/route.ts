import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { getRepo } from "@/lib/db";
import { ebayProvider } from "@/lib/comps/providers/ebay";
import { env } from "@/lib/env";
import { route, readJson } from "@/lib/http";

const Body = z.object({ target: z.enum(["anthropic", "supabase", "ebay"]) });

/**
 * Lightweight live checks. The Anthropic check retrieves model metadata
 * (no tokens used); the eBay check runs one small search.
 */
export const POST = route({ perm: "company_settings" }, async ({ ctx, req }) => {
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
        if (repo.mode !== "supabase") return { ok: false, message: "Supabase is not configured (local mode)." };
        await repo.getWorkspace(ctx.workspaceId);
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
