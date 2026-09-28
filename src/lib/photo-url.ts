import type { ItemPhoto } from "./types";

/** Public URL for a stored photo. Demo illustrations are static files. */
export function photoUrl(photo: Pick<ItemPhoto, "id" | "storage_path">, size: "full" | "thumb" = "full"): string {
  if (photo.storage_path.startsWith("demo/")) return `/${photo.storage_path}`;
  return `/api/photos/${photo.id}${size === "thumb" ? "?size=thumb" : ""}`;
}
