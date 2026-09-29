import { route, readJson } from "@/lib/http";
import { AnalysisPhotosSchema } from "@/lib/schemas";
import { setAnalysisPhotos } from "@/lib/services/items";

/** Choose which photos the AI analyzes (up to the supported limit). */
export const PUT = route<{ itemId: string }>({ perm: "capture", write: true }, async ({ ctx, req, params }) => {
  const { photo_ids } = AnalysisPhotosSchema.parse(await readJson(req));
  return { item: await setAnalysisPhotos(ctx, params.itemId, photo_ids) };
});
