import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { api, fixtures, trackConsoleErrors } from "./helpers";

const stamp = Date.now();
const photo = (name: string, i = 0) => ({ name, mimeType: "image/jpeg", buffer: readFileSync(fixtures[i % fixtures.length]) });
// The only plan wording a new business sees is the free-items count; nothing pushes a purchase.
const NO_UPSELL = /choose a plan|free trial|upgrade|subscription|billing/i;

async function newBusiness(page: Page, tag: string) {
  const email = `${tag}-${stamp}@journey.test`;
  await page.goto("/signup?next=/projects/new");
  await page.getByLabel("Business name").fill(`${tag} Estates ${stamp}`);
  await page.getByLabel("Your name").fill("Jo Journey");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password").fill("journey-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/projects\/new$/);
  return email;
}

async function newProject(page: Page, name: string) {
  await page.getByLabel("Project name").fill(name);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page).toHaveURL(/\/sales\/[^/]+\/import$/);
  return page.url().split("/sales/")[1].split("/")[0];
}

async function waitUntilAnalyzed(page: Page, saleId: string, n: number) {
  await expect
    .poll(async () => ((await api(page, "GET", `/api/sales/${saleId}/items`)).body.items ?? []).filter((i: { status: string }) => ["needs_review", "ready", "error"].includes(i.status)).length, { timeout: 60_000, intervals: [1000] })
    .toBe(n);
}

test("new visitor → sign up → project → upload → analyze → review → export; returning customer resumes", async ({ page, browser }) => {
  const errors = trackConsoleErrors(page);
  // Start a project as a visitor: sign-in first, then straight back to project creation.
  await page.goto("/");
  await page.getByRole("link", { name: "Start a project" }).click();
  await expect(page).toHaveURL(/\/signin\?next=%2Fprojects%2Fnew/);
  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(page.getByText("No payment details needed.")).toBeVisible();
  await page.getByLabel("Business name").fill(`Journey Estates ${stamp}`);
  await page.getByLabel("Your name").fill("Jo Journey");
  await page.getByLabel("Work email").fill(`journey-${stamp}@journey.test`);
  await page.getByLabel("Password").fill("journey-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/projects\/new$/);

  // Only a name is required.
  const saleId = await newProject(page, "Maple Street estate");

  // Three photos taken together: two of the lamp, one of the drill.
  await page.getByTestId("import-input").setInputFiles([photo("lamp-front.jpg", 0), photo("lamp-label.jpg", 1), photo("drill.jpg", 2)]);
  await expect(page.getByTestId("import-summary")).toHaveText("3 photos → 1 items");
  // Photos taken in the same instant are ordered by name, so split at whichever comes second.
  await page.getByRole("button", { name: /Start a new item at/ }).first().click();
  await expect(page.getByTestId("import-summary")).toHaveText("3 photos → 2 items");
  await page.getByTestId("import-start").click();
  await expect(page.getByTestId("import-progress")).toHaveText("3 of 3 photos · 2 of 2 items");
  await page.getByRole("button", { name: "Analyze 2 items" }).click();
  await expect(page).toHaveURL(new RegExp(`/sales/${saleId}$`));
  await waitUntilAnalyzed(page, saleId, 2);
  await expect(page.getByText(NO_UPSELL)).toHaveCount(0);
  await page.reload(); // the header count is drawn on page load
  await expect(page.getByTestId("free-usage")).toContainText("2 of 100 free items used");

  // Open the two-photo item: both photos belong to it.
  const items = (await api(page, "GET", `/api/sales/${saleId}/items`)).body.items as { id: string; item_number: number }[];
  const withCounts = await Promise.all(items.map(async (i) => ({ ...i, photos: (await api(page, "GET", `/api/items/${i.id}`)).body.photos.length as number })));
  expect(withCounts.map((i) => i.photos).sort()).toEqual([1, 2]);
  const lampItem = withCounts.find((i) => i.photos === 2)!;
  const num = String(lampItem.item_number).padStart(3, "0");
  await page.reload();
  await page.getByRole("link", { name: new RegExp(`Item ${num}`) }).click();
  await expect(page.getByText("Manage photos (2)")).toBeVisible();

  // Edit, price and approve. The suggestion and the approved price are kept apart.
  await page.locator("#f-title").fill("Brass table lamp");
  await page.locator("#f-desc").fill("Brass lamp with pleated shade; small dent on base.");
  await expect(page.getByText("Saved", { exact: true }).first()).toBeVisible();
  await page.locator("#approved-price").fill("25");
  await page.locator("#ack-missing_info").check();
  await page.getByRole("button", { name: "Approve and stay here" }).click();
  await expect(page.getByTestId("approved-price")).toHaveText("$25");

  // Results view: photo, name, price, status.
  await page.goto(`/sales/${saleId}`);
  const lamp = page.getByRole("link", { name: new RegExp(`Item ${num}: Brass table lamp`) });
  await expect(lamp).toContainText("approved");
  await expect(lamp.locator("img")).toBeVisible();

  // Export.
  await page.getByRole("link", { name: "Export" }).first().click();
  const [csv] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download CSV" }).click()]);
  const text = readFileSync((await csv.path())!, "utf8");
  expect(text).toContain("Brass table lamp");
  expect(text).toMatch(/,25,/);
  expect(errors).toEqual([]);

  // Returning customer on another device.
  const other = await browser.newContext();
  const back = await other.newPage();
  await back.goto("/signin");
  await back.getByLabel("Email", { exact: true }).fill(`journey-${stamp}@journey.test`);
  await back.getByLabel("Password").fill("journey-password-123");
  await back.getByRole("button", { name: "Sign in" }).click();
  await expect(back).toHaveURL(/\/dashboard/);
  await back.getByRole("link", { name: /Maple Street estate/ }).click();
  await expect(back.getByRole("link", { name: new RegExp(`Item ${num}: Brass table lamp`) })).toContainText("$25");
  await other.close();
});

test("folder upload suggests one item per subfolder", async ({ page }) => {
  await newBusiness(page, "folder");
  const saleId = await newProject(page, "Folder project");
  const root = path.join(os.tmpdir(), `ea-folder-${stamp}`, "House");
  for (const [dir, files] of [["Lamp", ["1.jpg", "2.jpg"]], ["Drill", ["3.jpg"]]] as const) {
    mkdirSync(path.join(root, dir), { recursive: true });
    files.forEach((f, i) => writeFileSync(path.join(root, dir, f), readFileSync(fixtures[i])));
  }
  writeFileSync(path.join(root, "notes.txt"), "not a photo");
  await page.getByTestId("folder-input").setInputFiles(root);
  await expect(page.getByTestId("import-summary")).toHaveText("3 photos → 2 items");
  await expect(page.getByText("Suggest items by")).toBeVisible();
  await expect(page.getByTestId("skipped-files")).toContainText("notes.txt (not a photo)");
  await page.getByTestId("import-start").click();
  await expect(page.getByTestId("import-progress")).toHaveText("3 of 3 photos · 2 of 2 items");
  const counts = await Promise.all(((await api(page, "GET", `/api/sales/${saleId}/items`)).body.items as { id: string }[]).map(async (i) => (await api(page, "GET", `/api/items/${i.id}`)).body.photos.length));
  expect(counts.sort()).toEqual([1, 2]);
});

test("a failed photo upload keeps the rest and retries on its own", async ({ page }) => {
  await newBusiness(page, "flaky");
  const saleId = await newProject(page, "Flaky upload");
  let blocked = true;
  await page.route("**/api/items/*/photos", async (route) => {
    if (blocked && route.request().postDataBuffer()?.includes("bad.jpg")) return route.abort("failed");
    return route.continue();
  });
  await page.getByTestId("import-input").setInputFiles([photo("good.jpg", 0), photo("bad.jpg", 1)]);
  // Photos taken in the same instant are ordered by name, so split at whichever comes second.
  await page.getByRole("button", { name: /Start a new item at/ }).first().click();
  await page.getByTestId("import-start").click();
  const failures = page.getByTestId("upload-failures");
  await expect(failures).toContainText("1 item needs another try", { timeout: 30_000 });
  await expect(page.getByTestId("import-progress")).toHaveText("1 of 2 photos · 1 of 2 items");
  blocked = false;
  await failures.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByTestId("import-progress")).toHaveText("2 of 2 photos · 2 of 2 items");
  await expect(page.getByTestId("upload-failures")).toHaveCount(0);
  expect((await api(page, "GET", `/api/sales/${saleId}/items`)).body.items).toHaveLength(2); // no duplicates
});

test("a failed analysis can be retried without re-running finished items", async ({ page }) => {
  await newBusiness(page, "aifail");
  const saleId = await newProject(page, "AI failure");
  expect((await api(page, "POST", "/api/settings", { simulate_ai_failures: 1 })).status).toBe(200);
  await page.getByTestId("import-input").setInputFiles([photo("a.jpg", 0), photo("b.jpg", 1)]);
  // Photos taken in the same instant are ordered by name, so split at whichever comes second.
  await page.getByRole("button", { name: /Start a new item at/ }).first().click();
  await page.getByTestId("import-start").click();
  await page.getByRole("button", { name: "Analyze 2 items" }).click();
  await waitUntilAnalyzed(page, saleId, 2);
  const before = (await api(page, "GET", `/api/sales/${saleId}/items`)).body.items as { id: string; status: string }[];
  const good = before.find((i) => i.status !== "error")!;
  const goodDoneAt = (await api(page, "GET", `/api/items/${good.id}`)).body.item.ai_completed_at;
  await page.reload();
  await expect(page.getByTestId("failed-items")).toContainText("1 item couldn't be analyzed");
  await page.getByTestId("failed-items").getByRole("button", { name: "Retry it" }).click();
  await expect.poll(async () => ((await api(page, "GET", `/api/sales/${saleId}/items`)).body.items as { status: string }[]).filter((i) => i.status === "error").length, { timeout: 30_000 }).toBe(0);
  expect((await api(page, "GET", `/api/items/${good.id}`)).body.item.ai_completed_at).toBe(goodDoneAt);
});

test("@responsive phone: camera and photo-library options, and the flow fits the screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await newBusiness(page, "phone");
  await newProject(page, "Phone project");
  const camera = page.getByTestId("camera-input");
  await expect(camera).toHaveAttribute("capture", "environment");
  await expect(camera).toHaveAttribute("accept", "image/*");
  await expect(page.getByText("Take photos")).toBeVisible();
  await expect(page.getByText("Choose photos")).toBeVisible();
  await expect(page.getByText("Choose a folder")).toBeHidden(); // multi-photo fallback on phones
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.getByTestId("import-input").setInputFiles([photo("p1.jpg", 0), photo("p2.jpg", 1)]);
  await expect(page.getByTestId("import-summary")).toContainText("2 photos →");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
