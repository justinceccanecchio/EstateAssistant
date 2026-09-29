import { expect, test } from "@playwright/test";
import { signInDemo, api, createSale, fixtures, itemIdFromUrl, photoTiles, startItem, trackConsoleErrors, waitForAnalysis } from "./helpers";

test.beforeEach(async ({ page }) => {
  await signInDemo(page);
});

test("scenario 1: new sale → 3 photos → draft → edit → comparables → price → approve → print one tag, CSV, report", async ({ page }) => {
  const errors = trackConsoleErrors(page);

  await page.goto("/sales/new");
  await page.getByLabel("Sale name").fill("Test Estate Sale");
  await page.getByRole("button", { name: "Create sale" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Test Estate Sale" })).toBeVisible();
  const saleId = page.url().split("/sales/")[1];
  await expect(page.getByTestId("prep-summary")).toContainText("Add your first item");

  await page.getByRole("link", { name: "Add item" }).first().click();
  await expect(page.getByTestId("recognition-off")).toBeVisible(); // honest about the offline analyzer
  await page.getByLabel("What is it?").fill("brass table lamp");
  await page.getByTestId("photo-input").setInputFiles(fixtures);
  await expect(photoTiles(page)).toHaveCount(3);
  await expect(page.getByTestId("capture-state")).toHaveText("Saved · 3 photos");
  await page.getByRole("button", { name: "Review item" }).click();

  await expect(page.getByRole("heading", { level: 1 })).toContainText("#001");
  await waitForAnalysis(page);
  const itemId = await itemIdFromUrl(page);
  await expect(page.locator("#f-title")).toHaveValue("Brass table lamp");
  // Photos stayed grouped under this one item.
  expect((await api(page, "GET", `/api/items/${itemId}`)).body.photos).toHaveLength(3);

  // Autosaved edits with an honest status.
  await page.locator("#f-title").fill("Brass table lamp with linen shade");
  await page.locator("#f-desc").fill("Brass-toned lamp with linen shade. Some tarnish on the base.");
  await page.locator("#f-condition").selectOption("fair");
  await expect(page.getByText("Saved", { exact: true }).first()).toBeVisible();

  // No comparables → abstains, nothing invented.
  await expect(page.getByTestId("insufficient-evidence")).toBeVisible();

  // Two manual comparables; sold/asking must be chosen explicitly.
  await page.getByRole("button", { name: "Add comparable" }).click();
  const form = page.getByRole("form", { name: "Add comparable" });
  await form.getByLabel("Price (USD)").fill("60");
  await form.getByLabel("Listing title").fill("Vintage brass table lamp");
  await form.getByRole("button", { name: "Add comparable" }).click();
  await expect(form.getByText("Choose Sold or Asking.")).toBeVisible();
  await form.getByText("Sold — a completed sale").click();
  await form.getByLabel("Link").fill("https://www.ebay.com/itm/1234567890");
  await form.getByRole("button", { name: "Add comparable" }).click();
  await expect(page.getByText(/Comparable C\d+ added/)).toBeVisible(); // "Your past sales" candidates may take the first numbers
  await form.getByText("Asking — listed, not sold").click();
  await form.getByLabel("Source").selectOption("Facebook Marketplace");
  await form.getByLabel("Price (USD)").fill("85");
  await form.getByLabel("Listing title").fill("Brass lamp, local pickup");
  await form.getByRole("button", { name: "Add comparable" }).click();
  await expect(page.getByTestId("comp-counts")).toHaveText("(1 sold · 1 asking used)");

  await page.getByRole("button", { name: "Update suggestion" }).click();
  const suggested = page.getByTestId("suggested-price");
  await expect(suggested).toBeVisible();
  const aiPrice = Number((await suggested.innerText()).replace(/[^0-9.]/g, ""));
  expect(aiPrice).toBeGreaterThan(0);
  await expect(page.getByText("Used in the current suggestion").first()).toBeVisible();

  // Operator overrides the price; approval requires acknowledging open checks.
  const finalPrice = aiPrice === 35 ? 30 : 35;
  await page.locator("#approved-price").fill(String(finalPrice));
  await expect(page.getByText(/You changed the suggestion/)).toBeVisible();
  await page.getByRole("button", { name: "Approve and stay here" }).click();
  await expect(page.locator("#set-price").getByText(/Confirm the checks? above to approve/)).toBeVisible();
  await page.locator("#ack-missing_info").check();
  await page.getByRole("button", { name: "Approve and stay here" }).click();
  await expect(page.getByTestId("approved-price")).toHaveText(`$${finalPrice}`);
  await expect(page.getByTestId("approved-panel")).toContainText(`AI suggested $${aiPrice}`);

  await page.reload();
  await expect(page.getByTestId("approved-price")).toHaveText(`$${finalPrice}`);
  await page.getByText("History").click();
  await expect(page.getByText(`Operator changed price from $${aiPrice} to $${finalPrice}`)).toBeVisible();

  // Exactly one item in the inventory.
  await page.goto(`/sales/${saleId}`);
  await expect(page.getByRole("list", { name: "Items" }).getByRole("listitem")).toHaveCount(1);

  // Print one selected tag from the item page.
  await page.goto(`/sales/${saleId}/items/${itemId}`);
  await page.getByRole("link", { name: "Print tag" }).click();
  await expect(page.getByTestId("tag-summary")).toContainText("1 of 1 approved tag selected");
  await expect(page.getByTestId("price-tag")).toHaveCount(1);
  await expect(page.getByTestId("tag-price")).toHaveText(`$${finalPrice}`);

  // CSV
  await page.goto(`/sales/${saleId}/export`);
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download CSV" }).click();
  const csv = await (await (await downloadPromise).createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8"));
  const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
  expect(lines).toHaveLength(2);
  expect(lines[1]).toMatch(/^001,Brass table lamp with linen shade,/);
  expect(lines[1]).toContain(`,${aiPrice},${finalPrice},Yes,Operator-set,No,`);
  expect(lines[1]).toMatch(/C\d+ \| eBay \| SOLD \| \$60/);
  expect(lines[1]).toMatch(/C\d+ \| Facebook Marketplace \| ASKING \| \$85/);

  // Report + PDF; internal notes excluded by default.
  await page.goto(`/sales/${saleId}/report`);
  await expect(page.getByTestId("report-item")).toHaveCount(1);
  await expect(page.getByTestId("report-total")).toHaveText(`$${finalPrice}`);
  const pdf = await page.request.get(`/api/sales/${saleId}/export/pdf`);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");

  expect(errors, errors.join("\n")).toEqual([]);
});

test("scenario 2: rapid capture survives a failed upload without cross-item leakage, and resumes after refresh", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const saleId = await createSale(page, "Rapid Sale");
  await page.goto(`/sales/${saleId}/items/new`);
  await page.getByLabel("What is it?").fill("table lamp");

  // Fail exactly one upload.
  let uploads = 0;
  await page.route("**/api/items/*/photos", async (route) => {
    if (route.request().method() === "POST" && ++uploads === 2) return route.abort("failed");
    return route.continue();
  });
  await page.getByTestId("photo-input").setInputFiles(fixtures.slice(0, 2));
  await expect(page.getByTestId("failed-upload")).toHaveCount(1);
  await expect(photoTiles(page)).toHaveCount(1);
  await page.unroute("**/api/items/*/photos");

  // Can't advance until the failure is resolved.
  await page.getByRole("button", { name: "Save & add next" }).click();
  await expect(page.getByTestId("failed-uploads")).toContainText("1 photo didn't upload");
  await page.getByRole("button", { name: "Continue with 1 saved photo" }).click();
  await page.getByRole("button", { name: "Save & add next" }).click();
  await expect(page.getByText("Item saved — keep going")).toBeVisible();

  // The next item starts clean: no leftover failed photo.
  await expect(page.getByTestId("failed-upload")).toHaveCount(0);
  await expect(page.getByTestId("capture-state")).toHaveText("Not saved yet");
  const recent = page.getByRole("complementary", { name: "Recently added" }).getByRole("listitem");
  await expect(recent).toHaveCount(1);

  // Second item: add a photo and a label, then refresh mid-capture.
  await page.getByLabel("What is it?").fill("dining chair");
  await page.getByTestId("photo-input").setInputFiles([fixtures[1]]);
  await expect(photoTiles(page)).toHaveCount(1);
  await page.getByLabel("Room").fill("Dining room");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Resumed item 002 — 1 saved photo/)).toBeVisible();
  await expect(page.getByLabel("What is it?")).toHaveValue("dining chair");
  await expect(page.getByLabel("Room")).toHaveValue("Dining room");
  await expect(photoTiles(page)).toHaveCount(1);
  await expect(recent).toHaveCount(2);

  // Server state: two items, one photo each.
  const { body } = await api(page, "GET", `/api/sales/${saleId}/items`);
  expect(body.items).toHaveLength(2);
  for (const it of body.items) expect((await api(page, "GET", `/api/items/${it.id}`)).body.photos).toHaveLength(1);
  expect(errors, errors.join("\n")).toEqual([]);
});

test("scenario 4: editing condition makes the suggestion outdated even after reload; update or set a manual price", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const saleId = await createSale(page, "Stale Sale");
  await startItem(page, saleId, "cordless drill", [fixtures[0]]);
  await page.getByRole("button", { name: "Review item" }).click();
  await waitForAnalysis(page);
  const itemId = await itemIdFromUrl(page);
  await api(page, "POST", `/api/items/${itemId}/comparables`, { source_name: "eBay", title: "Drill", price_type: "sold", price: 50 });
  await page.reload();
  await page.getByRole("button", { name: "Update suggestion" }).click();
  await expect(page.getByTestId("suggested-price")).toBeVisible();
  await expect(page.locator("#approved-price")).not.toHaveValue("");

  await page.locator("#f-condition").selectOption("poor");
  await expect(page.getByTestId("suggestion-outdated")).toContainText("Condition changed");
  await expect(page.locator("#approved-price")).toHaveValue(""); // outdated suggestion isn't prefilled
  await page.reload();
  await expect(page.getByTestId("suggestion-outdated")).toContainText("Condition changed");

  await page.goto(`/sales/${saleId}?attention=1`);
  await expect(page.getByText("Price outdated").first()).toBeVisible();

  // Manual price on an outdated suggestion needs an explicit decision.
  await page.goto(`/sales/${saleId}/items/${itemId}`);
  await page.locator("#approved-price").fill("20");
  await page.locator("#ack-missing_info").check();
  await page.getByRole("button", { name: "Approve and stay here" }).click();
  await expect(page.locator("#set-price").getByText(/Confirm the check above/)).toBeVisible();
  await page.locator("#ack-outdated_price").check();
  // …or update the suggestion instead: it clears the outdated state.
  await page.getByRole("button", { name: "Update suggestion" }).click();
  await expect(page.getByTestId("suggestion-outdated")).toHaveCount(0);
  await expect(page.locator("#approved-price")).toHaveValue("20"); // operator's price not overwritten
  expect(errors, errors.join("\n")).toEqual([]);
});

test("scenario 5: a stalled analysis offers Retry on the same item and photos, without inventing a price", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const saleId = await createSale(page, "Stall Sale");
  await startItem(page, saleId, "mantel clock [stall-once]", [fixtures[0], fixtures[1]]);
  await page.getByRole("button", { name: "Review item" }).click();
  await expect(page.getByTestId("analysis-running")).toBeVisible();
  const itemId = await itemIdFromUrl(page);
  await expect(page.getByTestId("analysis-stalled")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Retry analysis" }).click();
  await waitForAnalysis(page);
  await expect(page.locator("#f-title")).toHaveValue("Mantel clock");
  await expect(page.getByTestId("insufficient-evidence")).toBeVisible();
  await expect(page.getByTestId("suggested-price")).toHaveCount(0);
  const detail = await api(page, "GET", `/api/items/${itemId}`);
  expect(detail.body.photos).toHaveLength(2);
  expect((await api(page, "GET", `/api/sales/${saleId}/items`)).body.items).toHaveLength(1);
  expect(errors, errors.join("\n")).toEqual([]);
});

test("edits are saved before in-app navigation and on browser back", async ({ page }) => {
  const saleId = await createSale(page, "Edits Sale");
  await startItem(page, saleId, "vase", [fixtures[0]]);
  await page.getByRole("button", { name: "Review item" }).click();
  await waitForAnalysis(page);
  const itemId = await itemIdFromUrl(page);

  // Type and immediately follow an internal link (before the autosave delay).
  await page.locator("#f-title").fill("Blue glass vase");
  await page.getByRole("link", { name: "Edits Sale" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Edits Sale" })).toBeVisible();
  expect((await api(page, "GET", `/api/items/${itemId}`)).body.item.title).toBe("Blue glass vase");

  // Type and press browser back immediately.
  await page.goto(`/sales/${saleId}/items/${itemId}`, { waitUntil: "networkidle" });
  await page.locator("#f-desc").fill("Cobalt blue, no chips.");
  await page.goBack();
  await expect.poll(async () => (await api(page, "GET", `/api/items/${itemId}`)).body.item.description).toBe("Cobalt blue, no chips.");

  // Item arrows keep edits too.
  await page.goto(`/sales/${saleId}/items/${itemId}`, { waitUntil: "networkidle" });
  await page.locator("#f-room").fill("Hallway");
  await page.getByRole("link", { name: "Edits Sale" }).click();
  await expect.poll(async () => (await api(page, "GET", `/api/items/${itemId}`)).body.item.location).toBe("Hallway");
});

test("server enforces acknowledgements and the approved-item lock; duplicate clicks don't duplicate items", async ({ page }) => {
  const saleId = await createSale(page, "Rules Sale");
  await startItem(page, saleId, "toaster", [fixtures[0]]);
  const review = page.getByRole("button", { name: "Review item" });
  await review.dblclick();
  await waitForAnalysis(page);
  const itemId = await itemIdFromUrl(page);
  expect((await api(page, "GET", `/api/sales/${saleId}/items`)).body.items).toHaveLength(1);

  const noAck = await api(page, "POST", `/api/items/${itemId}/approve`, { approved_price: 10 });
  expect(noAck.status).toBe(422);
  expect(noAck.body.error).toMatch(/Confirm before approving/);
  const ok = await api(page, "POST", `/api/items/${itemId}/approve`, { approved_price: 10, acknowledged: ["missing_info"] });
  expect(ok.status).toBe(200);

  const edit = await api(page, "PATCH", `/api/items/${itemId}`, { title: "Changed after approval" });
  expect(edit.status).toBe(409);
  const comp = await api(page, "POST", `/api/items/${itemId}/comparables`, { source_name: "eBay", title: "x", price_type: "sold", price: 5 });
  expect(comp.status).toBe(409);
  const price = await api(page, "POST", `/api/items/${itemId}/price`);
  expect(price.status).toBe(409);
  const room = await api(page, "PATCH", `/api/items/${itemId}`, { location: "Kitchen" });
  expect(room.status).toBe(200);

  // Sale PATCH never erases omitted fields.
  await api(page, "PATCH", `/api/sales/${saleId}`, { city: "Springfield" });
  const renamed = await api(page, "PATCH", `/api/sales/${saleId}`, { name: "Rules Sale 2" });
  expect(renamed.body.sale.city).toBe("Springfield");
  const badDates = await api(page, "PATCH", `/api/sales/${saleId}`, { start_date: "2026-10-10", end_date: "2026-10-01" });
  expect(badDates.status).toBe(400);
});

test("batch review picks up finished analyses without leaving the page", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const saleId = await createSale(page, "Queue Sale");
  await startItem(page, saleId, "lamp", [fixtures[0]]);
  await page.getByRole("button", { name: "Save & add next" }).click();
  await page.getByLabel("What is it?").fill("radio [slow]");
  await page.getByTestId("photo-input").setInputFiles([fixtures[1]]);
  await expect(photoTiles(page)).toHaveCount(1);
  // Wait for this item's analyze request (the previous item's toast may still be showing).
  await Promise.all([page.waitForResponse((r) => r.url().endsWith("/analyze") && r.request().method() === "POST"), page.getByRole("button", { name: "Save & add next" }).click()]);
  await expect(page.getByText("Item saved — keep going").first()).toBeVisible();

  await page.goto(`/sales/${saleId}/review`);
  await expect(page.getByTestId("analyzing-list")).toContainText("radio");
  await expect(page.getByTestId("review-progress")).toContainText("of 1 to review");
  await expect(page.getByTestId("review-progress")).toContainText("of 2 to review", { timeout: 20_000 });
  await expect(page.getByTestId("analyzing-list")).toHaveCount(0);
  expect(errors, errors.join("\n")).toEqual([]);
});

test("demo sale is seeded, labeled, and filterable by room", async ({ page }) => {
  await page.goto("/dashboard");
  const demo = page.getByRole("link", { name: /Maple Street Estate Sale/ });
  await expect(demo).toContainText("Demo data");
  await demo.click();
  await expect(page.getByRole("list", { name: "Items" }).getByRole("listitem")).toHaveCount(8);
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByLabel("Room", { exact: true }).selectOption("Kitchen");
  await expect(page.getByRole("list", { name: "Items" }).getByRole("listitem")).toHaveCount(3);
  await expect(page).toHaveURL(/room=Kitchen/);
  await page.reload();
  await expect(page.getByRole("list", { name: "Items" }).getByRole("listitem")).toHaveCount(3);
  await page.goto(page.url().split("?")[0] + "/tags");
  await expect(page.getByTestId("price-tag")).toHaveCount(3);
  await expect(page.getByTestId("tag-lot")).toContainText("for the set of 12");
});
