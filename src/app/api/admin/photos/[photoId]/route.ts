import { getRepo, getStorage } from "@/lib/db";
import { adminRoute } from "@/lib/http";
import { isDemoPath, readDemoAsset } from "@/lib/services/photos";

/**
 * Read-only photo access for platform-admin support views. Viewing the
 * project that contains the photo is what gets audited (not every image).
 */
export const GET = adminRoute<{ photoId: string }>(async ({ req, params }) => {
  const repo = await getRepo();
  const photo = await repo.getPhoto(params.photoId);
  if (!photo) return new Response("Not found", { status: 404 });
  if (isDemoPath(photo.storage_path)) {
    const svg = await readDemoAsset(photo.storage_path);
    return svg ? new Response(new Uint8Array(svg), { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "private, no-store" } }) : new Response("Not found", { status: 404 });
  }
  const thumb = new URL(req.url).searchParams.get("size") === "thumb";
  const data = await getStorage().get(thumb && photo.thumb_path ? photo.thumb_path : photo.storage_path);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
});
