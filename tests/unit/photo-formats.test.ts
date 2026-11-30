/**
 * Photo formats through the real upload pipeline (sharp/libvips), against the
 * local repository and storage.
 *
 * `lamp-iphone.heic` is HEVC-coded HEIC written by Apple's ImageIO encoder (the
 * same encoder and codec as iPhone camera photos). The prebuilt sharp binaries,
 * including the linux-x64 build used on Vercel, can read its header but not
 * decode it, which is what failed in production. Set IPHONE_HEIC to the path of
 * a real iPhone photo to run the same checks against it locally (never commit one).
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "ea-photo-formats-"));
process.env.DATA_DIR = dataDir;
process.env.AI_PROVIDER = "mock";
process.env.DEMO_SEED = "false";
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

let items: typeof import("@/lib/services/items");
let photos: typeof import("@/lib/services/photos");
let http: typeof import("@/lib/http");
let repo: import("@/lib/db/repository").Repository;
const ctx = { workspaceId: "00000000-0000-4000-8000-0000000000f1", userId: "photo-user", role: "owner" as const };
let saleId: string;
const fixture = (name: string) => readFileSync(path.join(__dirname, "..", "fixtures", name));
const heic = () => fixture("lamp-iphone.heic");

beforeAll(async () => {
  items = await import("@/lib/services/items");
  photos = await import("@/lib/services/photos");
  http = await import("@/lib/http");
  const db = await import("@/lib/db");
  repo = await db.getRepo();
  await repo.createWorkspace({ id: ctx.workspaceId, name: "Photo Co", plan: "business", subscription_status: "active", is_demo: true });
  const sale = await repo.createSale({ workspace_id: ctx.workspaceId, name: "Photo Sale", address: null, city: null, state: null, zip: null, start_date: null, end_date: null, notes: null });
  saleId = sale.id;
});

afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

async function newItem(requestId: string) {
  return (await items.createItem(ctx, saleId, { client_request_id: requestId, quick_label: "lamp" })).item;
}

/** Every stored file for an item (full + thumb per photo). */
function storedFiles(item: { sale_id: string; id: string }) {
  const found: string[] = [];
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.includes(path.join(item.sale_id, item.id))) found.push(p);
    }
  };
  walk(dataDir);
  return found;
}

describe("photo formats", () => {
  it("the HEIC fixture is HEVC-coded HEIC whose header reads but whose pixels this sharp build can't decode", async () => {
    const buf = heic();
    expect(buf.toString("latin1", 4, 12)).toBe("ftypheic");
    const meta = await sharp(buf).metadata();
    expect(meta).toMatchObject({ format: "heif", compression: "hevc", width: 900, height: 700 });
    // Same failure as production: "source: bad seek … heif: … HEVC … has not been built in".
    await expect(sharp(buf).jpeg().toBuffer()).rejects.toThrow(/HEVC|heif|bad seek/i);
  });

  it("saves JPEG, PNG and a browser-converted HEIC (sent as JPEG) on one item, as stripped JPEGs", async () => {
    const item = await newItem("fmt-mixed");
    const png = fixture("lamp-label.png");
    expect((await sharp(png).metadata()).format).toBe("png");
    const uploads = [
      { buffer: fixture("lamp-full.jpg"), type: "image/jpeg", name: "front.jpg" },
      { buffer: png, type: "image/png", name: "label.png" },
      // What Safari/iOS uploads after converting an iPhone HEIC: JPEG bytes, original file name.
      { buffer: fixture("lamp-damage.jpg"), type: "image/jpeg", name: "IMG_4831.HEIC" },
      { buffer: await sharp(fixture("lamp-full.jpg")).avif().toBuffer(), type: "image/avif", name: "photo.avif" },
    ];
    for (const [i, u] of uploads.entries()) {
      const { photo, created } = await photos.savePhoto(item, { ...u, position: i });
      expect(created).toBe(true);
      expect(photo.content_type).toBe("image/jpeg");
    }
    const list = await repo.listPhotos(item.id);
    expect(list.map((p) => p.original_filename)).toEqual(["front.jpg", "label.png", "IMG_4831.HEIC", "photo.avif"]);
    expect(new Set(list.map((p) => p.item_id))).toEqual(new Set([item.id]));
    for (const p of list) expect(p.width).toBeGreaterThan(0);
    expect(storedFiles(item)).toHaveLength(list.length * 2);
  });

  it.each([
    ["image/heic", "IMG_0001.HEIC"],
    ["image/heif", "IMG_0002.heif"],
    ["", "IMG_0003.HEIC"], // some browsers send no type for .heic
  ])("rejects an undecodable HEIC (%s) with a clear JPEG message, saving nothing", async (type, name) => {
    const item = await newItem(`fmt-heic-${name}`);
    await photos.savePhoto(item, { buffer: fixture("lamp-full.jpg"), type: "image/jpeg", name: "ok.jpg" });
    const err = await photos.savePhoto(item, { buffer: heic(), type, name }).catch((e) => e);
    expect(err).toBeInstanceOf(photos.UploadError);
    expect(err.message).toBe(photos.HEIC_UNSUPPORTED_MESSAGE);
    expect(err.message).toMatch(/HEIC/);
    expect(err.message).toMatch(/JPEG/);
    // The earlier photo is untouched and nothing was left behind for the failed one.
    expect(await repo.listPhotos(item.id)).toHaveLength(1);
    expect(storedFiles(item)).toHaveLength(2);
  });

  it("a HEIC sent under a JPEG type still gets the HEIC message", async () => {
    await expect(photos.processUpload(heic(), "image/jpeg")).rejects.toThrow(photos.HEIC_UNSUPPORTED_MESSAGE);
  });

  it("an image whose header reads but whose data is broken is a 400 upload error, not a server error", async () => {
    const jpeg = fixture("lamp-full.jpg");
    const truncated = jpeg.subarray(0, Math.floor(jpeg.byteLength * 0.6));
    const err = await photos.processUpload(truncated, "image/jpeg").catch((e) => e);
    expect(err).toBeInstanceOf(photos.UploadError);
    expect(err.message).toMatch(/JPEG/);
  });

  it("the API turns the HEIC failure into a 400 with the message (not the generic 500)", async () => {
    const res = await http.handle(() => photos.processUpload(heic(), "image/heic"));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: photos.HEIC_UNSUPPORTED_MESSAGE });
  });

  it("keeps the existing limits", async () => {
    expect(photos.MAX_UPLOAD_BYTES).toBe(25 * 1024 * 1024);
    expect(photos.MAX_PHOTOS_PER_ITEM).toBe(24);
    await expect(photos.processUpload(Buffer.alloc(photos.MAX_UPLOAD_BYTES + 1), "image/heic")).rejects.toThrow(/25 MB/);
  });

  it.runIf(!!process.env.IPHONE_HEIC)("a real iPhone HEIC (IPHONE_HEIC) gets the same clear message", async () => {
    const buf = readFileSync(process.env.IPHONE_HEIC!);
    expect((await sharp(buf).metadata()).compression).toBe("hevc");
    await expect(photos.processUpload(buf, "image/heic")).rejects.toThrow(photos.HEIC_UNSUPPORTED_MESSAGE);
  });
});

describe("browser HEIC detection", () => {
  it("recognises HEIC by type, or by extension when the type is missing", async () => {
    const { isHeicFile } = await import("@/lib/client/upload");
    expect(isHeicFile({ type: "image/heic", name: "a.jpg" })).toBe(true);
    expect(isHeicFile({ type: "image/heif", name: "a" })).toBe(true);
    expect(isHeicFile({ type: "image/heic-sequence", name: "a.heics" })).toBe(true);
    expect(isHeicFile({ type: "", name: "IMG_1.HEIC" })).toBe(true);
    expect(isHeicFile({ type: "application/octet-stream", name: "IMG_1.heif" })).toBe(true);
    expect(isHeicFile({ type: "image/jpeg", name: "IMG_1.HEIC" })).toBe(false); // already converted
    expect(isHeicFile({ type: "image/png", name: "a.png" })).toBe(false);
  });
});
