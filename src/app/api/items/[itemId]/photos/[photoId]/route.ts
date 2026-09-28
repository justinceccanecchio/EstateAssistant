import { getRequestContext } from "@/lib/auth/context";
import { handle } from "@/lib/http";
import { removePhoto } from "@/lib/services/items";

export async function DELETE(_req: Request, ctx: RouteContext<"/api/items/[itemId]/photos/[photoId]">) {
  return handle(async () => {
    const { itemId, photoId } = await ctx.params;
    await removePhoto(await getRequestContext(), itemId, photoId);
    return { ok: true };
  });
}
