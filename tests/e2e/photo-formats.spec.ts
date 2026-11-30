import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { api, createSale, fixtures, itemIdFromUrl, photoTiles, signInDemo } from "./helpers";

/**
 * HEVC-coded HEIC (what iPhones save). Chromium can't decode it, so it reaches
 * the server as-is, and the server can't decode it either: the upload must fail
 * with a clear "use JPEG" message while the JPEG and PNG on the same item save.
 */
const fixture = (name: string) => path.join(__dirname, "..", "fixtures", name);
const heic = { name: "IMG_4831.HEIC", mimeType: "image/heic", buffer: readFileSync(fixture("lamp-iphone.heic")) };

test.beforeEach(async ({ page }) => {
  await signInDemo(page);
});

test("JPEG, PNG and HEIC on one item: JPEG and PNG save, HEIC shows a clear JPEG message", async ({ page }) => {
  const saleId = await createSale(page, "Photo Formats Sale");
  await page.goto(`/sales/${saleId}/items/new`);
  await page.getByLabel("What is it?").fill("brass lamp");

  const responses: number[] = [];
  page.on("response", (r) => {
    if (r.request().method() === "POST" && /\/api\/items\/[^/]+\/photos$/.test(r.url())) responses.push(r.status());
  });
  await page.getByTestId("photo-input").setInputFiles([
    { name: "lamp-full.jpg", mimeType: "image/jpeg", buffer: readFileSync(fixtures[0]) },
    { name: "label.png", mimeType: "image/png", buffer: readFileSync(fixture("lamp-label.png")) },
    heic,
    { name: "lamp-damage.jpg", mimeType: "image/jpeg", buffer: readFileSync(fixtures[2]) },
  ]);

  await expect(photoTiles(page)).toHaveCount(3);
  const failed = page.getByTestId("failed-upload");
  await expect(failed).toHaveCount(1);
  await expect(failed).toContainText("HEIC photos can't be processed. Please upload a JPEG or PNG instead");
  await expect(page.getByTestId("capture-state")).toHaveText("Saved · 3 photos");
  expect(responses.sort()).toEqual([201, 201, 201, 400]); // a 400 with a message, never a 500

  // Continue past the failure; the three good photos stay on this item.
  await page.getByRole("button", { name: "Review item" }).click();
  await expect(page.getByTestId("failed-uploads")).toContainText("1 photo didn't upload");
  await page.getByRole("button", { name: "Continue with 3 saved photos" }).click();
  await expect(failed).toHaveCount(0);
  await page.getByRole("button", { name: "Review item" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("#001");
  const itemId = await itemIdFromUrl(page);
  const photos = (await api(page, "GET", `/api/items/${itemId}`)).body.photos as { original_filename: string; content_type: string }[];
  expect(photos.map((p) => p.original_filename)).toEqual(["lamp-full.jpg", "label.png", "lamp-damage.jpg"]);
  expect(new Set(photos.map((p) => p.content_type))).toEqual(new Set(["image/jpeg"]));
});

test("photo API answers an undecodable HEIC with 400 and the message", async ({ page }) => {
  const saleId = await createSale(page, "HEIC API Sale");
  const created = await api(page, "POST", `/api/sales/${saleId}/items`, { client_request_id: "heic-api-item", quick_label: "lamp" });
  expect(created.status).toBeLessThan(300);
  const itemId = created.body.item.id as string;
  const res = await page.request.post(`/api/items/${itemId}/photos`, { multipart: { file: heic } });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toMatch(/^HEIC photos can't be processed\. Please upload a JPEG or PNG instead/);
  const jpeg = await page.request.post(`/api/items/${itemId}/photos`, { multipart: { file: { name: "a.jpg", mimeType: "image/jpeg", buffer: readFileSync(fixtures[0]) } } });
  expect(jpeg.status()).toBe(201);
});
