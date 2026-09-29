import { getRequestContext } from "@/lib/auth/context";
import { handle, readJson } from "@/lib/http";
import { AnalysisPhotosSchema } from "@/lib/schemas";
import { setAnalysisPhotos } from "@/lib/services/items";

/** Choose which photos the AI analyzes (up to the supported limit). */
export async function PUT(req: Request, ctx: RouteContext<"/api/items/[itemId]/analysis-photos">) {
  return handle(async () => {
    const { itemId } = await ctx.params;
    const { photo_ids } = AnalysisPhotosSchema.parse(await readJson(req));
    return { item: await setAnalysisPhotos(await getRequestContext(), itemId, photo_ids) };
  });
}
