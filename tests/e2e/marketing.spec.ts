import { expect, test } from "@playwright/test";
import { trackConsoleErrors } from "./helpers";

test("@responsive home: logo and name with exactly four centered options, no sales button", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await page.goto("/");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "EstateAssistant" })).toBeInViewport();
  const options = page.getByTestId("home-options").getByRole("link");
  await expect(options).toHaveText(["How it works", "Pricing", "Book a demo", "Demo company"]);
  for (const o of await options.all()) await expect(o).toBeInViewport();
  await expect(page.getByRole("link", { name: /^(your )?sales$/i })).toHaveCount(0);
  // The header only has a discreet sign-in link; the four options aren't repeated.
  await expect(page.getByRole("banner").getByRole("link")).toHaveText(["Sign in"]);
  const hrefs = await options.evaluateAll((els) => els.map((e) => e.getAttribute("href")));
  expect(hrefs).toEqual(["/demo", "/pricing", "/contact", "/demo-company"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test("@responsive how it works: the steps, no calculator, and the simple pricing statement", async ({ page }) => {
  await page.goto("/demo");
  const steps = page.getByRole("navigation", { name: "Steps" }).getByRole("link");
  await expect(steps).toHaveText(["1. Import", "2. AI drafts", "3. Bulk review", "4. Estimate", "5. Settle up"]);
  await expect(page.getByText("Five steps, shown below with sample screens.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sell on sale day from any phone" })).toHaveCount(0);
  await expect(page.locator("#step-6")).toHaveCount(0);
  await expect(page.getByText("Your first 25 items are free.").first()).toBeVisible();
  await expect(page.getByText(/14 days|150 analyzed/)).toHaveCount(0);
  await expect(page.getByTestId("cost-calculator")).toHaveCount(0);
  await expect(page.getByText("What will it cost?")).toHaveCount(0);
  await expect(page.locator('a[href*="#cost"]')).toHaveCount(0);
  await expect(page.getByTestId("pricing-statement")).toContainText("Anything over 2,000 items per month will be priced separately.");
  await expect(page.getByTestId("pricing-statement").getByRole("link", { name: "Ask for a custom quote" })).toHaveAttribute("href", "/contact");
  await expect(page.getByRole("link", { name: "Explore the demo company" })).toHaveAttribute("href", "/demo-company");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("pricing shows the plans; contact collects a demo request", async ({ page }) => {
  await page.goto("/pricing");
  const plans = page.getByTestId("plans");
  await expect(plans).toContainText("$75");
  await expect(plans).toContainText("$150");
  await expect(plans).toContainText("Custom");
  await expect(page.getByTestId("pricing-statement")).toContainText("Anything over 2,000 items per month will be priced separately.");
  await expect(page.locator('a[href*="#cost"]')).toHaveCount(0);
  await expect(page.getByTestId("free-offer")).toHaveText("Your first 25 items are free. Choose a plan to continue after that. No credit card required to get started.");
  await expect(plans.getByRole("link", { name: "Try 25 items free" })).toHaveCount(2);
  await expect(page.getByText(/14-day|14 days|150 AI-analyzed/)).toHaveCount(0);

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
