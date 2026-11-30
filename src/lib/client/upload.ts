"use client";

const MAX_EDGE = 2000;
/** Hosting platforms cap request bodies (Vercel: 4.5 MB), so uploads are kept below this. */
export const MAX_UPLOAD_BODY = 4_000_000;

/** HEIC/HEIF by type or, when the browser reports no type (common for .heic outside Safari), by extension. */
export function isHeicFile(file: { type: string; name: string }): boolean {
  return /^image\/hei[cf](-sequence)?$/i.test(file.type) || (!/^image\/(jpeg|png|webp|avif|gif)$/i.test(file.type) && /\.(heic|heif)$/i.test(file.name));
}

type Decoded = { source: CanvasImageSource; width: number; height: number; release: () => void };

/** Decode with createImageBitmap, falling back to an <img> (older WebKit decodes HEIC there but not in createImageBitmap). */
async function decodeImage(file: File): Promise<Decoded> {
  try {
    const bitmap = await createImageBitmap(file);
    return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      if (!img.naturalWidth) throw new Error("Image could not be decoded");
      return { source: img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(url) };
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
  }
}

/**
 * Prepare a photo for upload in the browser.
 * - HEIC/HEIF is always converted to JPEG when the browser can decode it
 *   (Safari and every iOS browser can). The server can't decode HEVC-coded
 *   HEIC: the prebuilt image library only includes an AV1 (AVIF) decoder.
 * - Large JPEG/PNG/WebP photos are downscaled (faster on cellular, and under
 *   the host's request-size limit).
 * Falls back to the original file if the browser can't decode it (e.g. HEIC in
 * Chrome); the server then validates it and, for HEIC, explains how to send a JPEG.
 */
export async function prepareImage(file: File): Promise<Blob> {
  const heic = isHeicFile(file);
  if (!heic && (file.size < 1_500_000 || !/^image\/(jpeg|png|webp)$/i.test(file.type))) return file;
  let decoded: Decoded;
  try {
    decoded = await decodeImage(file);
  } catch {
    return file;
  }
  try {
    const { source, width, height } = decoded;
    const longest = Math.max(width, height);
    if (!heic && longest <= MAX_EDGE && file.size < MAX_UPLOAD_BODY) return file;
    const encode = async (edge: number, quality: number) => {
      const scale = Math.min(1, edge / longest);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
      return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    };
    let blob = await encode(MAX_EDGE, 0.86);
    if (blob && blob.size >= MAX_UPLOAD_BODY) blob = await encode(1600, 0.8);
    if (!blob) return file;
    // A converted HEIC is always sent as JPEG, even if it came out larger than the original.
    return heic || blob.size < file.size || file.size >= MAX_UPLOAD_BODY ? blob : file;
  } catch {
    return file;
  } finally {
    decoded.release();
  }
}

/** Upload with progress events (fetch has no upload progress). */
export function uploadWithProgress<T>(
  url: string,
  blob: Blob,
  filename: string,
  fields: Record<string, string>,
  onProgress: (fraction: number) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      let body: unknown = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as T);
      else if (xhr.status === 413) reject(new Error("This photo is too large to upload. Try a smaller photo, or a JPEG instead of HEIC."));
      else reject(new Error((body as { error?: string }).error ?? `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("Upload failed — check your connection and retry."));
    xhr.ontimeout = () => reject(new Error("Upload timed out — retry."));
    xhr.timeout = 120_000;
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append("file", blob, filename);
    xhr.send(form);
  });
}
