import { getRequestContext } from "@/lib/auth/context";
import { getRepo } from "@/lib/db";
import { handle, readJson } from "@/lib/http";
import { UpdateItemSchema } from "@/lib/schemas";
import { deleteItem, loadItem, updateItemFields } from "@/lib/services/items";

export async function GET(_req: Request, ctx: RouteContext<"/api/items/[itemId]">) {
  return handle(async () => {
    const { itemId } = await ctx.params;
    const item = await loadItem(await getRequestContext(), itemId);
    const repo = await getRepo();
    const [photos, comparables] = await Promise.all([repo.listPhotos(item.id), repo.listComparables(item.id)]);
    return { item, photos, comparables };
  });
}

export async function PATCH(req: Request, ctx: RouteContext<"/api/items/[itemId]">) {
  return handle(async () => {
    const { itemId } = await ctx.params;
    const input = UpdateItemSchema.parse(await readJson(req));
    return { item: await updateItemFields(await getRequestContext(), itemId, input) };
  });
}

export async function DELETE(_req: Request, ctx: RouteContext<"/api/items/[itemId]">) {
  return handle(async () => {
    const { itemId } = await ctx.params;
    await deleteItem(await getRequestContext(), itemId);
    return { ok: true };
  });
}
