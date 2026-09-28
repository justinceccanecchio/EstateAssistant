import { expect, test } from "@playwright/test";
import { addItemWithPhotos, createSale, fixtures, trackConsoleErrors } from "./helpers";

test("completion test: sale → item with 3 photos → AI draft → comps → price → approve → tags, CSV, report", async ({ page }) => {
  const errors = trackConsoleErrors(page);

  // Landing → Start a Sale
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Prepare estate sales faster." })).toBeVisible();
  await page.getByRole("link", { name: "Start a Sale" }).first().click();
  await page.getByLabel("Sale name").fill("Test Estate Sale");
  await page.getByRole("button", { name: "Create sale" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Test Estate Sale" })).toBeVisible();
  const saleId = page.url().split("/sales/")[1];
  await expect(page.getByText("No items yet")).toBeVisible();

  // Add item with three photos; item is saved before analysis
  await page.getByRole("link", { name: "Add Items" }).first().click();
  await addItemWithPhotos(page, saleId, "brass table lamp");
  await expect(page.getByText("Saved · 3 photos")).toBeVisible();
  await page.getByRole("button", { name: "Analyze & review" }).click();

  // AI draft arrives (mock provider) and is editable
  await expect(page.getByRole("heading", { level: 1 })).toContainText("#001");
  await expect(page.getByText("Needs Review").first()).toBeVisible({ timeout: 30_000 });
  const title = page.locator("#f-title");
  await expect(title).toHaveValue("Brass table lamp");
  await expect(page.getByRole("img", { name: /photo 1/i }).first()).toBeVisible();
  await title.fill("Brass table lamp with linen shade");
  await page.locator("#f-condition").selectOption("fair");
  await page.locator("#f-desc").fill("Brass-toned lamp with linen shade. Some tarnish on the base.");
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expect(page.getByText("Changes saved")).toBeVisible();

  // Analysis auto-priced with no comps → insufficient evidence, nothing invented
  await expect(page.getByTestId("insufficient-evidence")).toBeVisible();
  await expect(page.getByTestId("suggested-price")).toHaveCount(0);

  // Two manual comparables
  await page.getByRole("button", { name: "Add Comparable" }).click();
  const form = page.getByRole("form", { name: "Add comparable" });
  await form.getByLabel("Price", { exact: true }).fill("60");
  await form.getByLabel("Listing title").fill("Vintage brass table lamp");
  await form.getByLabel("Link").fill("https://www.ebay.com/itm/1234567890");
  await form.getByRole("button", { name: "Add comparable" }).click();
  await expect(page.getByText("Comparable added")).toBeVisible();
  await form.getByText("Asking (listing price)").click();
  await form.getByLabel("Source").selectOption("Facebook Marketplace");
  await form.getByLabel("Price", { exact: true }).fill("85");
  await form.getByLabel("Listing title").fill("Brass lamp, local pickup");
  await form.getByRole("button", { name: "Add comparable" }).click();
  await expect(page.getByText("(1 sold · 1 asking)")).toBeVisible();

  // Evidence-aware recommendation
  await page.getByRole("button", { name: "Update suggestion" }).click();
  const suggested = page.getByTestId("suggested-price");
  await expect(suggested).toBeVisible();
  const aiPrice = Number((await suggested.innerText()).replace(/[^0-9.]/g, ""));
  expect(aiPrice).toBeGreaterThan(0);
  await expect(page.getByText("Moderate evidence").first()).toBeVisible();

  // Operator changes the price and approves
  const finalPrice = aiPrice === 35 ? 30 : 35;
  await page.locator("#approved-price").fill(String(finalPrice));
  await expect(page.getByText("Your price differs from the suggestion")).toBeVisible();
  await page.getByLabel(/Missing information acknowledged/).check();
  await page.getByRole("button", { name: "Approve Item" }).click();
  await expect(page.getByTestId("approved-price")).toHaveText(`$${finalPrice}`);
  await expect(page.getByTestId("approved-panel")).toContainText(`AI suggested $${aiPrice}`);

  // Persistence after refresh; both AI and operator prices preserved
  await page.reload();
  await expect(page.getByTestId("approved-price")).toHaveText(`$${finalPrice}`);
  await expect(page.getByTestId("approved-panel")).toContainText(`AI suggested $${aiPrice}`);
  await page.getByText("History").click();
  await expect(page.getByText(`Operator changed price from $${aiPrice} to $${finalPrice}`)).toBeVisible();

  // Inventory: exactly one item, approved
  await page.goto(`/sales/${saleId}`);
  const cards = page.getByRole("list", { name: "Items" }).getByRole("listitem");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Approved");
  await expect(cards.first()).toContainText(`$${finalPrice}`);

  // Printable tag shows the approved price
  await page.goto(`/sales/${saleId}/tags`);
  const tag = page.getByTestId("price-tag");
  await expect(tag).toHaveCount(1);
  await expect(tag.getByTestId("tag-price")).toHaveText(`$${finalPrice}`);
  await expect(tag).toContainText("Brass table lamp with linen shade");
  await page.getByRole("link", { name: "4 per page" }).click();
  await expect(page).toHaveURL(/layout=4/);
  await expect(page.getByTestId("tag-price")).toHaveText(`$${finalPrice}`);

  // CSV export via the export center
  await page.goto(`/sales/${saleId}/export`);
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download CSV" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^test-estate-sale-inventory-.*\.csv$/);
  const csv = await (await download.createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString("utf8"));
  const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
  expect(lines).toHaveLength(2);
  expect(lines[0]).toContain("AI Suggested Price,Approved Price");
  expect(lines[1]).toMatch(/^001,Brass table lamp with linen shade,Lighting,/);
  expect(lines[1]).toContain(`,${aiPrice},${finalPrice},Yes,`);
  expect(lines[1]).toContain("SOLD | $60");
  expect(lines[1]).toContain("ASKING | $85");

  // Printable report + PDF
  await page.goto(`/sales/${saleId}/report`);
  await expect(page.getByTestId("report-item")).toHaveCount(1);
  await expect(page.getByTestId("report-total")).toHaveText(`$${finalPrice}`);
  const pdf = await page.request.get(`/api/sales/${saleId}/export/pdf`);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  await page.goto(`/sales/${saleId}/report?type=evidence`);
  await expect(page.getByText("Pricing evidence report — internal")).toBeVisible();
  await expect(page.getByText(`AI suggestion: $${aiPrice}`)).toBeVisible();

  // Dashboard reflects the sale
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Test Estate Sale" })).toBeVisible();

  expect(errors, `console errors: ${errors.join("\n")}`).toEqual([]);
});

test("failure handling: AI failure keeps item and photos; retry updates the same record", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const saleId = await createSale(page, "Failure Test Sale");

  // Arrange a simulated AI failure
  await page.goto("/settings");
  await page.getByRole("button", { name: "Fail next analysis" }).click();
  await expect(page.getByText(/Next\s+1\s+AI analysis will fail/)).toBeVisible();

  await addItemWithPhotos(page, saleId, "ceramic vase");
  await page.getByRole("button", { name: "Analyze & review" }).click();
  const banner = page.getByTestId("analysis-error");
  await expect(banner).toBeVisible({ timeout: 30_000 });
  await expect(banner).toContainText("We saved your photos, but analysis failed.");
  await expect(page.getByText("Analysis Failed").first()).toBeVisible();
  const itemUrl = page.url();

  // Photos are still attached
  await page.getByText("Manage photos (3)").click();
  await expect(page.getByRole("list", { name: "Item photos" }).getByRole("img", { name: /^Photo \d/ })).toHaveCount(3);

  // Retry → same item, now reviewable
  await banner.getByRole("button", { name: "Retry analysis" }).click();
  await expect(page.getByText("Needs Review").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#f-title")).toHaveValue("Ceramic vase");
  expect(page.url()).toBe(itemUrl);

  await page.goto(`/sales/${saleId}`);
  await expect(page.getByRole("list", { name: "Items" }).getByRole("listitem")).toHaveCount(1);
  expect(errors, errors.join("\n")).toEqual([]);
});

test("uncertain pricing: zero comps yields insufficient evidence; operator can still price and approve", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const saleId = await createSale(page, "Unusual Items Sale");
  await addItemWithPhotos(page, saleId, "unusual brass object", [fixtures[0]]);
  await page.getByRole("button", { name: "Analyze & review" }).click();
  await expect(page.getByText("Needs Review").first()).toBeVisible({ timeout: 30_000 });

  // Auto-pricing after analysis already abstained
  await expect(page.getByTestId("insufficient-evidence")).toContainText(
    "More comparable information is needed before a supported price recommendation can be made.",
  );
  await expect(page.getByText("Insufficient evidence").first()).toBeVisible();
  await expect(page.getByTestId("suggested-price")).toHaveCount(0);

  await page.locator("#approved-price").fill("15");
  await page.getByLabel(/Missing information acknowledged/).check();
  await page.getByRole("button", { name: "Approve Item" }).click();
  await expect(page.getByTestId("approved-price")).toHaveText("$15");
  expect(errors, errors.join("\n")).toEqual([]);
});

test("rapid capture: finish several items without waiting for analysis", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const saleId = await createSale(page, "Rapid Capture Sale");
  await page.goto(`/sales/${saleId}/items/new`);
  for (const label of ["table lamp", "dining chair", "cordless drill"]) {
    await page.getByLabel("What is it?").fill(label);
    await page.getByTestId("photo-input").setInputFiles([fixtures[0]]);
    await expect(page.getByRole("list", { name: "Item photos" }).getByRole("img", { name: /^Photo 1/ })).toBeVisible();
    await page.getByRole("button", { name: "Analyze & add next item" }).click();
    await expect(page.getByText(/is being analyzed/).last()).toBeVisible();
    await expect(page.getByLabel("What is it?")).toHaveValue("");
  }
  const queue = page.getByRole("complementary", { name: "This session" }).getByRole("listitem");
  await expect(queue).toHaveCount(3);
  await expect(queue.filter({ hasText: "Analyzing" })).toHaveCount(0, { timeout: 30_000 });

  await page.goto(`/sales/${saleId}`);
  await expect(page.getByRole("list", { name: "Items" }).getByRole("listitem")).toHaveCount(3);

  // Batch review with keyboard: approve the first ready/needs-review item
  await page.goto(`/sales/${saleId}/review`);
  await expect(page.getByText("of 3 to review")).toBeVisible();
  await page.locator("#review-price").fill("20");
  await page.locator("body").click({ position: { x: 5, y: 300 } });
  await page.keyboard.press("a");
  await expect(page.getByText("of 2 to review")).toBeVisible();
  expect(errors, errors.join("\n")).toEqual([]);
});

test("demo sale is seeded and clearly labeled", async ({ page }) => {
  await page.goto("/dashboard");
  const demo = page.getByRole("link", { name: /Maple Street Estate Sale/ });
  await expect(demo).toBeVisible();
  await expect(demo).toContainText("Demo data");
  await demo.click();
  await expect(page.getByRole("list", { name: "Items" }).getByRole("listitem")).toHaveCount(8);
  await page.goto(page.url() + "/tags");
  await expect(page.getByTestId("price-tag")).toHaveCount(3);
});
