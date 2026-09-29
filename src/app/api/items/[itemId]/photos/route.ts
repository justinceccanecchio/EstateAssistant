import { getRequestContext } from "@/lib/auth/context";
import { handle, readJson } from "@/lib/http";
import { PhotoOrderSchema } from "@/lib/schemas";
import { loadItem, reorderPhotos, ServiceError } from "@/lib/services/items";
import { MAX_UPLOAD_BYTES, savePhoto, UploadError } from "@/lib/services/photos";
import { getRepo } from "@/lib/db";

export const maxDuration = 60;

/** Upload one photo (multipart field "file"). The client uploads files one at a time for progress. */
export async function POST(req: Request, ctx: RouteContext<"/api/items/[itemId]/photos">) {
  return handle(async () => {
    const { itemId } = await ctx.params;
    const item = await loadItem(await getRequestContext(), itemId);
    if (item.status === "approved") throw new ServiceError("Reopen this item before adding photos.", 409);
    // Reject oversized uploads before buffering the body.
    const declared = Number(req.headers.get("content-length") ?? 0);
    if (declared > MAX_UPLOAD_BYTES + 64 * 1024) throw new UploadError("Photo is larger than 25 MB. Try a smaller photo.");
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw new UploadError("Upload didn't arrive complete. Try again.");
    }
    const file = form.get("file");
    if (!(file instanceof File)) throw new UploadError("No photo was attached.");
    const clientUploadId = String(form.get("client_upload_id") ?? "").slice(0, 100) || null;
    const positionHint = Number(form.get("position"));
    const { photo, created } = await savePhoto(item, {
      buffer: Buffer.from(await file.arrayBuffer()),
      type: file.type,
      name: file.name,
      clientUploadId,
      position: Number.isSafeInteger(positionHint) && positionHint >= 0 ? positionHint : null,
    });
    if (created) {
      const repo = await getRepo();
      await repo.logActivity({ workspace_id: item.workspace_id, sale_id: item.sale_id, item_id: item.id, type: "photo_uploaded", message: "Photo uploaded", metadata: { photo_id: photo.id } });
    }
    return Response.json({ photo, created }, { status: created ? 201 : 200 });
  });
}

/** Reorder photos and/or choose the primary photo. */
export async function PATCH(req: Request, ctx: RouteContext<"/api/items/[itemId]/photos">) {
  return handle(async () => {
    const { itemId } = await ctx.params;
    const input = PhotoOrderSchema.parse(await readJson(req));
    return { photos: await reorderPhotos(await getRequestContext(), itemId, input) };
  });
}
