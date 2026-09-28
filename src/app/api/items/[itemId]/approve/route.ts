import { getRequestContext } from "@/lib/auth/context";
import { handle, readJson } from "@/lib/http";
import { ApproveItemSchema } from "@/lib/schemas";
import { approveItem } from "@/lib/services/items";

export async function POST(req: Request, ctx: RouteContext<"/api/items/[itemId]/approve">) {
  return handle(async () => {
    const { itemId } = await ctx.params;
    const input = ApproveItemSchema.parse(await readJson(req));
    return { item: await approveItem(await getRequestContext(), itemId, input) };
  });
}
