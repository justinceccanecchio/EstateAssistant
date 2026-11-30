import "server-only";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type { AiImage } from "../ai/provider";
import { getRepo, getStorage } from "../db";
import { PhotoLimitError } from "../db/repository";
import type { Item, ItemPhoto } from "../types";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const MAX_PHOTOS_PER_ITEM = 24;
/** Photos sent to the AI per analysis. The operator chooses which ones. */
export const MAX_ANALYSIS_PHOTOS = 8;
export const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/avif", "image/gif"];
const STORED_MAX_EDGE = 1600; // Claude vision works best at <= ~1568px on the long edge
const THUMB_EDGE = 480;

export class UploadError extends Error {}

/**
 * Shown when an iPhone HEIC photo reaches the server undecoded. The prebuilt
 * sharp/libvips binaries (including the linux-x64 build Vercel runs) ship
 * libheif with the AV1 decoder only: they read a HEIC file's header but cannot
 * decode its HEVC-coded pixels. Browsers that can decode HEIC (Safari, all
 * iOS browsers) convert it to JPEG before upload; others send it as-is.
 */
export const HEIC_UNSUPPORTED_MESSAGE =
  "HEIC photos can't be processed. Please upload a JPEG or PNG instead: on iPhone, share or export the photo as JPEG, or set Settings > Camera > Formats to \"Most Compatible\".";
const UNREADABLE_MESSAGE = "This photo couldn't be processed. Please save it as a JPEG or PNG and upload it again.";

/** HEIF-family container (HEIC, HEIF image sequences), recognised by its `ftyp` box rather than the declared type. */
function isHeicContainer(buf: Buffer): boolean {
  if (buf.byteLength < 12 || buf.toString("latin1", 4, 8) !== "ftyp") return false;
  return ["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"].includes(buf.toString("latin1", 8, 12));
}

const looksLikeHeic = (buf: Buffer, declaredType: string) => /hei[cf]/i.test(declaredType) || isHeicContainer(buf);

/**
 * Validate and normalize an uploaded photo. The file's declared type is not
 * trusted: sharp decodes the bytes, which rejects anything that isn't a real
 * image. Output is a metadata-stripped JPEG (removes GPS/EXIF data),
 * auto-rotated using EXIF orientation. Anything that can't be decoded becomes
 * an UploadError (a 400 with a message suggesting JPEG), never a server error.
 */
export async function processUpload(buf: Buffer, declaredType: string) {
  if (buf.byteLength === 0) throw new UploadError("The file is empty.");
  if (buf.byteLength > MAX_UPLOAD_BYTES) throw new UploadError("Photo is larger than 25 MB. Try a smaller photo.");
  if (declaredType && !ACCEPTED_TYPES.includes(declaredType.toLowerCase()))
    throw new UploadError("Only photos (JPEG, PNG, WebP, HEIC) can be uploaded.");
  let meta: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
  try {
    meta = await sharp(buf, { failOn: "error", limitInputPixels: 100_000_000 }).metadata();
  } catch {
    if (looksLikeHeic(buf, declaredType)) throw new UploadError(HEIC_UNSUPPORTED_MESSAGE);
    throw new UploadError("That file isn't a readable image.");
  }
  if (!meta.format || !["jpeg", "png", "webp", "heif", "avif", "gif", "tiff"].includes(meta.format))
    throw new UploadError("Unsupported image format.");

  // Reading the header (above) succeeds for HEIC even when the pixels can't be decoded,
  // so decoding failures are caught here. libvips reports them as e.g.
  // "source: bad seek … heif: … Support for this compression format has not been built in: HEVC".
  try {
    const base = sharp(buf, { failOn: "error" }).rotate();
    const full = await base
      .clone()
      .resize({ width: STORED_MAX_EDGE, height: STORED_MAX_EDGE, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    const thumb = await base
      .clone()
      .resize({ width: THUMB_EDGE, height: THUMB_EDGE, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 76, mozjpeg: true })
      .toBuffer();
    return { full: full.data, width: full.info.width, height: full.info.height, thumb };
  } catch (err) {
    const heic = (meta.format === "heif" && meta.compression !== "av1") || looksLikeHeic(buf, declaredType);
    const reason = err instanceof Error ? err.message.split("\n").filter(Boolean).pop() : String(err);
    console.warn(`[photos] could not decode upload (format=${meta.format}, compression=${meta.compression ?? "-"}): ${reason}`);
    throw new UploadError(heic ? HEIC_UNSUPPORTED_MESSAGE : UNREADABLE_MESSAGE);
  }
}

export async function savePhoto(
  item: Item,
  file: { buffer: Buffer; type: string; name: string | null; clientUploadId?: string | null; position?: number | null },
): Promise<{ photo: ItemPhoto; created: boolean }> {
  const repo = await getRepo();
  const existing = await repo.listPhotos(item.id);
  // A retried upload whose first attempt succeeded returns the saved photo instead of duplicating it.
  if (file.clientUploadId) {
    const dup = existing.find((p) => p.client_upload_id === file.clientUploadId);
    if (dup) return { photo: dup, created: false };
  }
  if (existing.length >= MAX_PHOTOS_PER_ITEM) throw new UploadError(`An item can have up to ${MAX_PHOTOS_PER_ITEM} photos.`);
  const processed = await processUpload(file.buffer, file.type);
  const id = randomUUID();
  const key = `${item.sale_id}/${item.id}/${id}.jpg`;
  const thumbKey = `${item.sale_id}/${item.id}/${id}_thumb.jpg`;
  const storage = getStorage();
  try {
    await storage.put(key, processed.full, "image/jpeg");
    await storage.put(thumbKey, processed.thumb, "image/jpeg");
    const result = await repo.addPhoto(
      {
        id,
        item_id: item.id,
        sale_id: item.sale_id,
        storage_path: key,
        thumb_path: thumbKey,
        content_type: "image/jpeg",
        width: processed.width,
        height: processed.height,
        size_bytes: processed.full.byteLength,
        original_filename: file.name?.slice(0, 200) ?? null,
        client_upload_id: file.clientUploadId ?? null,
        // Order follows the operator's selection, not network completion order.
        position: file.position ?? undefined,
      },
      MAX_PHOTOS_PER_ITEM,
    );
    // Lost a race with an identical retry: drop our copy of the files.
    if (!result.created) await storage.remove([key, thumbKey]).catch(() => undefined);
    return result;
  } catch (err) {
    // Partial failure (e.g. thumbnail or database write) leaves no orphaned files.
    await storage.remove([key, thumbKey]).catch(() => undefined);
    if (err instanceof PhotoLimitError) throw new UploadError(err.message);
    throw err;
  }
}

/* Demo photos are static SVG illustrations in /public/demo. */
export const DEMO_PREFIX = "demo/";
export const isDemoPath = (p: string) => p.startsWith(DEMO_PREFIX);

export async function readDemoAsset(storagePath: string): Promise<Buffer | null> {
  const name = storagePath.slice(DEMO_PREFIX.length);
  if (!/^[a-z0-9-]+\.svg$/.test(name)) return null;
  try {
    return await fs.readFile(path.join(process.cwd(), "public", "demo", name));
  } catch {
    return null;
  }
}

/** Load photos for AI analysis, converting demo SVGs to JPEG. */
export async function loadImagesForAi(photos: ItemPhoto[], max = 8): Promise<AiImage[]> {
  const storage = getStorage();
  const out: AiImage[] = [];
  for (const p of photos.slice(0, max)) {
    if (isDemoPath(p.storage_path)) {
      const svg = await readDemoAsset(p.storage_path);
      if (svg) out.push({ data: await sharp(svg).resize({ width: 1024 }).jpeg().toBuffer(), mediaType: "image/jpeg" });
      continue;
    }
    const buf = await storage.get(p.storage_path);
    if (buf) out.push({ data: buf, mediaType: "image/jpeg" });
  }
  return out;
}
