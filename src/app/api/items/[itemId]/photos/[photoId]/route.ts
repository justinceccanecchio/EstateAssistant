import { route } from "@/lib/http";
import { removePhoto } from "@/lib/services/items";

export const DELETE = route<{ itemId: string; photoId: string }>({ perm: "capture", write: true }, async ({ ctx, params }) => {
  await removePhoto(ctx, params.itemId, params.photoId);
  return { ok: true };
});
