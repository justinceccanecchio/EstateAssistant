import { expect, test } from "@playwright/test";
import { createSale, fixtures, trackConsoleErrors } from "./helpers";

test("mobile: capture an item and approve it from a phone", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const saleId = await createSale(page, "Phone Sale");
  // Sticky primary action on the sale page
  await page.getByRole("link", { name: "Add Items" }).last().click();
  await page.getByLabel("What is it?").fill("table lamp");
  await page.getByTestId("photo-input").setInputFiles(fixtures.slice(0, 2));
  await expect(page.getByRole("list", { name: "Item photos" }).getByRole("img", { name: /^Photo \d/ })).toHaveCount(2);
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await expect(page.getByText("Needs Review").first()).toBeVisible({ timeout: 30_000 });
  await page.locator("#mobile-price").fill("12");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByTestId("approved-price")).toHaveText("$12");

  await page.goto(`/sales/${saleId}`);
  // No horizontal overflow on a phone
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  expect(errors, errors.join("\n")).toEqual([]);
});
