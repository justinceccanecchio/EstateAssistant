import { getRequestContext } from "@/lib/auth/context";
import { handle } from "@/lib/http";
import { reopenItem } from "@/lib/services/items";

export async function POST(_req: Request, ctx: RouteContext<"/api/items/[itemId]/reopen">) {
  return handle(async () => {
    const { itemId } = await ctx.params;
    return { item: await reopenItem(await getRequestContext(), itemId) };
  });
}
