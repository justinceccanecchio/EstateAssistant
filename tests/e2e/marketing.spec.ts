import { expect, test } from "@playwright/test";
import { trackConsoleErrors } from "./helpers";

test("@responsive home: logo, name, one line, and exactly two options", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "EstateAssistant" })).toBeInViewport();
  await expect(page.getByTestId("home-description")).toHaveText("Upload your item photos. Get organized descriptions and suggested estate-sale prices.");
  const options = page.getByTestId("home-options").getByRole("link");
  await expect(options).toHaveText(["Start a project", "How it works"]);
  expect(await options.evaluateAll((els) => els.map((e) => e.getAttribute("href")))).toEqual(["/projects/new", "/how-it-works"]);
  // Only a discreet sign-in link besides the two options; no pricing, trial, demo or sales clutter.
  await expect(page.getByRole("banner").getByRole("link")).toHaveText(["Sign in"]);
  for (const text of [/^pricing$/i, /free trial|items free/i, /book a demo/i, /demo company/i, /revenue/i]) await expect(page.getByText(text)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test("@responsive how it works explains the real service in four steps", async ({ page }) => {
  await page.goto("/how-it-works");
  const steps = page.getByTestId("how-steps").getByRole("heading");
  await expect(steps).toHaveText(["Create a project", "Upload and group photos", "Get AI-assisted descriptions and pricing", "Review, save and export"]);
  for (const text of [/sell on sale day/i, /see pricing|plans start|per month/i, /free trial|items free/i, /Heritage/]) await expect(page.getByRole("main").getByText(text)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Start a project" }).last()).toHaveAttribute("href", "/projects/new");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("retired pages redirect; no pricing or billing anywhere in the way", async ({ page, request }) => {
  await page.goto("/pricing");
  await expect(page).toHaveURL(/\/how-it-works$/);
  await page.goto("/demo-company");
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/demo");
  await expect(page).toHaveURL(/\/how-it-works$/);
  for (const path of ["/", "/how-it-works", "/contact", "/signin", "/signup"]) {
    await page.goto(path);
    await expect(page.locator('a[href="/pricing"], a[href="/demo-company"], a[href="/billing"]')).toHaveCount(0);
  }
  expect((await request.post("/api/auth/demo", { data: {} })).status()).toBe(200); // test-only switch is on here
});

test("contact form works", async ({ page }) => {
  await page.goto("/contact");
  await page.getByLabel("Name").fill("Pat Lee");
  await page.getByLabel("Work email").fill("pat@example.test");
  await page.getByLabel("Company").fill("Lee Estate Services");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("we'll be in touch")).toBeVisible();
});

test("the old public preview is gone and app pages require sign-in", async ({ page, request }) => {
  for (const path of ["/p/anything", "/sales/abc/preview"]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect([404, 307]).toContain(res.status());
  }
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/signin/);
  expect((await request.get("/api/sales/abc/items")).status()).toBe(401);
});

test("sign-in forms never put a password in the address bar, even before scripts load", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  for (const path of ["/signin", "/signup", "/admin/signin"]) {
    await page.goto(path);
    await page.getByLabel(/^(Email|Work email)$/).fill("someone@example.test");
    await page.getByLabel("Password").fill("not-in-the-url-123");
    if (path === "/signup") {
      await page.getByLabel("Business name").fill("No JS Co");
      await page.getByLabel("Your name").fill("No JS");
    }
    await page.getByLabel("Password").press("Enter");
    await page.waitForLoadState();
    expect(page.url(), path).not.toContain("not-in-the-url");
    expect(page.url(), path).not.toContain("password");
  }
  await context.close();
});
