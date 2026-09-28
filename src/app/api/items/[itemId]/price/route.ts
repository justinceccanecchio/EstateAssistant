import { getRequestContext } from "@/lib/auth/context";
import { handle } from "@/lib/http";
import { generatePricing } from "@/lib/services/items";

export const maxDuration = 120;

export async function POST(_req: Request, ctx: RouteContext<"/api/items/[itemId]/price">) {
  return handle(async () => {
    const { itemId } = await ctx.params;
    return await generatePricing(itemId, await getRequestContext());
  });
}
