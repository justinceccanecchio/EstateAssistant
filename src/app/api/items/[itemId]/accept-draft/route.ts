import { getRequestContext } from "@/lib/auth/context";
import { handle } from "@/lib/http";
import { acceptDraft } from "@/lib/services/items";

export async function POST(_req: Request, ctx: RouteContext<"/api/items/[itemId]/accept-draft">) {
  return handle(async () => {
    const { itemId } = await ctx.params;
    return { item: await acceptDraft(await getRequestContext(), itemId) };
  });
}
