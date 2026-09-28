import { expect, type Page } from "@playwright/test";
import path from "node:path";

export const fixtures = ["lamp-full.jpg", "lamp-label.jpg", "lamp-damage.jpg"].map((f) => path.join(__dirname, "..", "fixtures", f));

/** Fail the test on any browser console error or uncaught exception. */
export function trackConsoleErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(err.message));
  return errors;
}

export async function createSale(page: Page, name: string) {
  await page.goto("/dashboard");
  await page.getByRole("link", { name: "New Sale" }).click();
  await page.getByLabel("Sale name").fill(name);
  await page.getByRole("button", { name: "Create sale" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return page.url().split("/sales/")[1];
}

export async function addItemWithPhotos(page: Page, saleId: string, label: string, files = fixtures) {
  await page.goto(`/sales/${saleId}/items/new`);
  await page.getByLabel("What is it?").fill(label);
  await page.getByTestId("photo-input").setInputFiles(files);
  await expect(page.getByRole("list", { name: "Item photos" }).getByRole("img", { name: /^Photo \d/ })).toHaveCount(files.length);
}
