import { getSessionContext } from "@/lib/auth/context";
import { getRepo, getStorage } from "@/lib/db";
import { isDemoPath, readDemoAsset } from "@/lib/services/photos";

/** Serve a stored photo. Storage stays private; ownership is checked here. */
export async function GET(req: Request, ctx: RouteContext<"/api/photos/[photoId]">) {
  const { photoId } = await ctx.params;
  // Photos are private to the company that owns them. Signed-out requests learn nothing about which photos exist.
  const rc = await getSessionContext();
  if (!rc) return new Response("Sign in required", { status: 401 });
  const repo = await getRepo();
  const photo = await repo.getPhoto(photoId);
  const item = photo ? await repo.getItem(photo.item_id) : null;
  if (!photo || !item || item.workspace_id !== rc.workspaceId) return new Response("Not found", { status: 404 });

  if (isDemoPath(photo.storage_path)) {
    const svg = await readDemoAsset(photo.storage_path);
    if (!svg) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(svg), { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "private, max-age=86400" } });
  }
  const wantsThumb = new URL(req.url).searchParams.get("size") === "thumb";
  const key = wantsThumb && photo.thumb_path ? photo.thumb_path : photo.storage_path;
  const data = await getStorage().get(key);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "image/jpeg",
      // Photo bytes never change for a given id.
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
