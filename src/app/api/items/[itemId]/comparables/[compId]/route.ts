import { getRequestContext } from "@/lib/auth/context";
import { handle, readJson } from "@/lib/http";
import { UpdateComparableSchema } from "@/lib/schemas";
import { deleteComparable, updateComparable } from "@/lib/services/items";

export async function PATCH(req: Request, ctx: RouteContext<"/api/items/[itemId]/comparables/[compId]">) {
  return handle(async () => {
    const { itemId, compId } = await ctx.params;
    const patch = UpdateComparableSchema.parse(await readJson(req));
    return { comparable: await updateComparable(await getRequestContext(), itemId, compId, patch) };
  });
}

export async function DELETE(_req: Request, ctx: RouteContext<"/api/items/[itemId]/comparables/[compId]">) {
  return handle(async () => {
    const { itemId, compId } = await ctx.params;
    await deleteComparable(await getRequestContext(), itemId, compId);
    return { ok: true };
  });
}
