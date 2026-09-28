import { z } from "zod";
import { getRequestContext } from "@/lib/auth/context";
import { handle } from "@/lib/http";
import { searchComparables } from "@/lib/services/items";

export const maxDuration = 60;

const Body = z.object({ terms: z.array(z.string().trim().max(100)).max(5).optional() });

/** Search configured external sources (official APIs only). */
export async function POST(req: Request, ctx: RouteContext<"/api/items/[itemId]/comparables/search">) {
  return handle(async () => {
    const { itemId } = await ctx.params;
    const body = Body.parse(await req.json().catch(() => ({})));
    return await searchComparables(await getRequestContext(), itemId, body.terms);
  });
}
