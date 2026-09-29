import { expect, type Page } from "@playwright/test";
import path from "node:path";

export const fixtures = ["lamp-full.jpg", "lamp-label.jpg", "lamp-damage.jpg"].map((f) => path.join(__dirname, "..", "fixtures", f));

/** Fail the test on any browser console error or uncaught exception. */
export function trackConsoleErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" && !/Failed to load resource/.test(msg.text())) errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(err.message));
  return errors;
}

export async function createSale(page: Page, name: string) {
  await page.goto("/sales/new");
  await page.getByLabel("Sale name").fill(name);
  await page.getByRole("button", { name: "Create sale" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return page.url().split("/sales/")[1].split("?")[0];
}

export const photoTiles = (page: Page) => page.getByRole("list", { name: "Item photos" }).getByRole("img", { name: /^Photo \d/ });

export async function startItem(page: Page, saleId: string, label: string, files = fixtures) {
  await page.goto(`/sales/${saleId}/items/new`);
  await expect(page.getByTestId("capture-state")).toBeVisible();
  await page.getByLabel("What is it?").fill(label);
  await page.getByTestId("photo-input").setInputFiles(files);
  await expect(photoTiles(page)).toHaveCount(files.length);
}

/** Wait until the mock analysis pipeline has finished for the open item page. */
export async function waitForAnalysis(page: Page) {
  await expect(page.getByTestId("analysis-running")).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByText(/Needs Review|Ready to Approve/).first()).toBeVisible({ timeout: 30_000 });
}

export async function itemIdFromUrl(page: Page) {
  return page.url().split("/items/")[1].split("?")[0];
}

export async function api(page: Page, method: string, url: string, data?: unknown) {
  const res = await page.request.fetch(url, { method, data: data === undefined ? undefined : JSON.stringify(data), headers: { "Content-Type": "application/json" } });
  return { status: res.status(), body: await res.json().catch(() => ({})) };
}

/** Sign in as a demo-company user (local demo mode only). Cookies are shared with the page. */
export async function signInDemo(page: Page, role: "owner" | "pricer" | "staff" = "owner") {
  const res = await page.request.post("/api/auth/demo", { data: { role } });
  expect(res.ok(), await res.text()).toBeTruthy();
}
