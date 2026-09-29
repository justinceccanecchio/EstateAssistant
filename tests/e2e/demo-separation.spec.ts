import { expect, test, type Page } from "@playwright/test";
import { api, signInDemo, trackConsoleErrors } from "./helpers";

const stamp = Date.now();

async function signUp(page: Page, company: string) {
  await page.goto("/signup");
  await page.getByLabel("Company name").fill(company);
  await page.getByLabel("Your name").fill("Rae Real");
  await page.getByLabel("Work email").fill(`${company.replace(/\W+/g, "-").toLowerCase()}@real.test`);
  await page.getByLabel("Password").fill("real-company-password");
  await page.getByRole("button", { name: "Try 25 items free" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

async function totals(page: Page) {
  const get = (id: string) => page.getByTestId(id).innerText();
  return { sales: await get("total-sales"), items: await get("total-items"), priced: await get("total-priced"), sold: await get("total-sold") };
}

test("a real company starts at zero, real activity updates it, and the demo company stays separate", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const company = `Zero Co ${stamp}`;
  await signUp(page, company);

  // Empty real company: zeros, $0, and a clear first step.
  expect(await totals(page)).toEqual({ sales: "0", items: "0", priced: "$0", sold: "$0" });
  await expect(page.getByText("No sales yet")).toBeVisible();
  await expect(page.getByRole("link", { name: "Create your first sale" })).toBeVisible();
  await expect(page.getByTestId("demo-indicator")).toHaveCount(0);

  // Real activity: one sale, one approved item, one recorded sale.
  const sale = (await api(page, "POST", "/api/sales", { name: "First real sale" })).body.sale;
  const item = (await api(page, "POST", `/api/sales/${sale.id}/items`, { client_request_id: `real-${stamp}`, quick_label: "Oak side table" })).body.item;
  expect((await api(page, "POST", `/api/items/${item.id}/approve`, { approved_price: 40, acknowledged: [] })).status).toBe(200);
  await page.reload();
  expect(await totals(page)).toEqual({ sales: "1", items: "1", priced: "$40", sold: "$0" }); // priced isn't collected
  expect((await api(page, "POST", `/api/items/${item.id}/sell`, { quantity: 1, discount_pct: 25, payment_method: "cash", sale_day: 2 })).status).toBe(200);
  await page.reload();
  expect(await totals(page)).toEqual({ sales: "1", items: "1", priced: "$40", sold: "$30" });

  // Enter the demo company: clearly marked, sample totals, the real company untouched.
  await page.goto("/");
  await page.getByTestId("home-options").getByRole("link", { name: "Demo company" }).click();
  await expect(page).toHaveURL(/\/demo-company$/);
  await page.getByTestId("open-demo-company").click();
  await expect(page.getByTestId("demo-indicator")).toContainText("Demo company — sample data");
  await expect(page.getByTestId("current-company")).toContainText("Heritage Estate Services");
  await expect(page.getByRole("link", { name: /Whitmore Manor/ })).toBeVisible();

  // Exit: straight back to the real company, still signed in, numbers unchanged.
  await page.getByTestId("exit-demo").click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByTestId("current-company")).toHaveText(company);
  await expect(page.getByTestId("demo-indicator")).toHaveCount(0);
  expect(await totals(page)).toEqual({ sales: "1", items: "1", priced: "$40", sold: "$30" });
  await expect(page.getByRole("link", { name: /Whitmore Manor|Maple Street/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a visitor who opens the demo is signed out again on exit", async ({ page }) => {
  await page.goto("/demo-company");
  await page.getByTestId("open-demo-company").click();
  await expect(page.getByTestId("demo-indicator")).toBeVisible();
  await page.getByTestId("exit-demo").click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/signin/);
});

test("every top-left logo returns home", async ({ page }) => {
  for (const path of ["/pricing", "/demo", "/contact", "/demo-company", "/signin", "/signup"]) {
    await page.goto(path);
    await page.getByRole("link", { name: "EstateAssistant home" }).first().click();
    await expect(page, `logo on ${path}`).toHaveURL(/\/$/);
  }
  await signInDemo(page);
  for (const path of ["/dashboard", "/team", "/billing"]) {
    await page.goto(path);
    const logo = page.getByRole("banner").getByRole("link", { name: "EstateAssistant home" });
    await expect(logo).toHaveAttribute("href", "/");
    await logo.focus();
    await logo.click();
    await expect(page, `logo on ${path}`).toHaveURL(/\/$/);
  }
});

test("billing states that usage above 2,000 items is priced separately", async ({ page }) => {
  await signUp(page, `Bill Co ${stamp}`);
  await page.goto("/billing");
  await expect(page.getByTestId("overage-section")).toContainText(/Choose a plan|priced separately/);
  const res = await api(page, "POST", "/api/billing/overage", { allowed: true });
  expect(res.status).toBe(400); // trial: no automatic extra charges
});

test("free start on a small phone: offer, usage notice and billing fit the screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.goto("/signup");
  await expect(page.getByText("Your first 25 items are free.")).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
  await signUp(page, `Phone Co ${stamp}`);
  await expect(page.getByTestId("free-usage")).toContainText("0 of 25 free items used");
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.goto("/billing");
  await expect(page.getByTestId("usage-count")).toContainText("0 of 25 free items used");
  expect(await overflow()).toBeLessThanOrEqual(0);
});
