import { expect, test } from "@playwright/test";
import { trackConsoleErrors } from "./helpers";

test("@responsive home is the name and logo in the middle, with the options along the top", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await page.goto("/");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "EstateAssistant" })).toBeInViewport();
  const nav = page.getByRole("navigation", { name: "Main" });
  for (const name of ["How it works", "Pricing", "Book a demo", "Sign in"]) await expect(nav.getByRole("link", { name })).toBeVisible();
  await nav.getByRole("link", { name: "How it works" }).click();
  await expect(page).toHaveURL(/\/demo$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test("@responsive how-it-works demo page shows the steps and a working cost calculator", async ({ page }) => {
  await page.goto("/demo");
  for (const step of ["Import", "AI drafts", "Bulk review", "Estimate", "Sale day", "Settle up"]) await expect(page.getByRole("link", { name: new RegExp(step) }).first()).toBeVisible();
  const calc = page.getByTestId("cost-calculator");
  await expect(calc.getByTestId("calc-plan")).toHaveText("Business"); // 4 people > Professional's 3 seats
  await calc.getByLabel("People on your team").fill("2");
  await calc.getByLabel("Items per sale").fill("100");
  await expect(calc.getByTestId("calc-plan")).toHaveText("Professional");
  await expect(calc.getByTestId("calc-total")).toHaveText("$75");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("pricing shows the plans; contact collects a demo request", async ({ page }) => {
  await page.goto("/pricing");
  const plans = page.getByTestId("plans");
  await expect(plans).toContainText("$75");
  await expect(plans).toContainText("$150");
  await expect(plans).toContainText("Custom");

  await page.goto("/contact");
  await page.getByLabel("Name").fill("Pat Lee");
  await page.getByLabel("Work email").fill("pat@example.test");
  await page.getByLabel("Company").fill("Lee Estate Services");
  await page.getByRole("button", { name: "Request a demo" }).click();
  await expect(page.getByText("we'll be in touch")).toBeVisible();
});

test("the public preview is gone and app pages require sign-in", async ({ page, request }) => {
  for (const path of ["/p/anything", "/sales/abc/preview"]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect([404, 307]).toContain(res.status());
    if (res.status() === 307) expect(res.headers().location).toContain("/signin");
  }
  expect((await request.get("/api/public/sales/abc")).status()).toBe(404);
  expect((await request.post("/api/sales/abc/sharing", { data: {} })).status()).toBe(404);

  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/signin/);
  const api = await request.get("/api/sales/abc/items");
  expect(api.status()).toBe(401);
});
