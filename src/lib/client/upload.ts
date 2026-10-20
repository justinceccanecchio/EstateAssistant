"use client";

const MAX_EDGE = 2000;
/** Hosting platforms cap request bodies (Vercel: 4.5 MB), so uploads are kept below this. */
export const MAX_UPLOAD_BODY = 4_000_000;

/**
 * Downscale large photos in the browser before upload (faster on cellular,
 * and under the host's request-size limit). Falls back to the original file if
 * the browser can't decode it (e.g. HEIC in Chrome) — the server validates and
 * normalizes either way.
 */
export async function prepareImage(file: File): Promise<Blob> {
  if (file.size < 1_500_000 || !/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const longest = Math.max(bitmap.width, bitmap.height);
    if (longest <= MAX_EDGE && file.size < MAX_UPLOAD_BODY && !/hei[cf]/i.test(file.type)) {
      bitmap.close();
      return file;
    }
    const encode = async (edge: number, quality: number) => {
      const scale = Math.min(1, edge / longest);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    };
    let blob = await encode(MAX_EDGE, 0.86);
    if (blob && blob.size >= MAX_UPLOAD_BODY) blob = await encode(1600, 0.8);
    bitmap.close();
    return blob && (blob.size < file.size || file.size >= MAX_UPLOAD_BODY) ? blob : file;
  } catch {
    return file;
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
