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
  await page.goto("/projects/new");
  await page.getByLabel("Project name").fill(name);
  await page.getByRole("button", { name: "Create project" }).click();
  // New projects open on the upload step; tests continue from the project page.
  await expect(page).toHaveURL(/\/sales\/[^/]+\/import$/);
  const id = page.url().split("/sales/")[1].split("/")[0];
  await page.goto(`/sales/${id}`);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return id;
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

/** Newest link emailed to an address. The test server stores email in its local data file (EMAIL_TRANSPORT=outbox). */
export async function emailedLink(to: string, contains: string): Promise<string> {
  const { readFileSync } = await import("node:fs");
  const file = path.join(process.cwd(), ".data-e2e", "db.json");
  let link: string | undefined;
  await expect
    .poll(
      () => {
        try {
          const db = JSON.parse(readFileSync(file, "utf8")) as { email_outbox?: { to: string; link: string; created_at: string }[] };
          link = (db.email_outbox ?? []).filter((m) => m.to === to && m.link.includes(contains)).sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0]?.link;
        } catch {}
        return Boolean(link);
      },
      { timeout: 10_000 },
    )
    .toBe(true);
  const url = new URL(link!);
  return url.pathname + url.search;
}
