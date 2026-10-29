import { expect, test, type Page } from "@playwright/test";
import { api, signInDemo, trackConsoleErrors } from "./helpers";

const stamp = Date.now();

async function signUp(page: Page, company: string) {
  await page.goto("/signup");
  await page.getByLabel("Business name").fill(company);
  await page.getByLabel("Your name").fill("Rae Real");
  await page.getByLabel("Work email").fill(`${company.replace(/\W+/g, "-").toLowerCase()}@real.test`);
  await page.getByLabel("Password").fill("real-company-password");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/projects\/new/);
  await page.goto("/dashboard");
}

const totals = async (page: Page) => ({
  sales: await page.getByTestId("total-sales").innerText(),
  items: await page.getByTestId("total-items").innerText(),
  priced: await page.getByTestId("total-priced").innerText(),
});

test("a new business starts clean; real activity updates totals; sample data stays out", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const company = `Zero Co ${stamp}`;
  await signUp(page, company);
  expect(await totals(page)).toEqual({ sales: "0", items: "0", priced: "$0" });
  await expect(page.getByText("No projects yet")).toBeVisible();
  await expect(page.getByRole("link", { name: "Start your first project" })).toBeVisible();
  await expect(page.getByText(/Maple Street|Whitmore|Heritage|sample/i)).toHaveCount(0);

  const sale = (await api(page, "POST", "/api/sales", { name: "First real project" })).body.sale;
  const item = (await api(page, "POST", `/api/sales/${sale.id}/items`, { client_request_id: `real-${stamp}`, quick_label: "Oak side table" })).body.item;
  expect((await api(page, "POST", `/api/items/${item.id}/approve`, { approved_price: 40, acknowledged: [] })).status).toBe(200);
  await page.reload();
  expect(await totals(page)).toEqual({ sales: "1", items: "1", priced: "$40" });
  await expect(page.getByText("not money collected")).toBeVisible();

  // The sample company (development/test only) is separate; exiting returns to the real company.
  const res = await page.request.post("/api/auth/demo", { data: { role: "owner" } });
  expect(res.ok()).toBeTruthy();
  await page.goto("/dashboard");
  await expect(page.getByTestId("demo-indicator")).toBeVisible();
  await page.getByTestId("exit-demo").click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByTestId("current-company")).toHaveText(company);
  expect(await totals(page)).toEqual({ sales: "1", items: "1", priced: "$40" });
  expect(errors).toEqual([]);
});

test("every top-left logo returns home", async ({ page }) => {
  for (const path of ["/how-it-works", "/contact", "/signin", "/signup"]) {
    await page.goto(path);
    await page.getByRole("link", { name: "EstateAssistant home" }).first().click();
    await expect(page, `logo on ${path}`).toHaveURL(/\/$/);
  }
  await signInDemo(page);
  for (const path of ["/dashboard", "/team", "/projects/new"]) {
    await page.goto(path);
    const logo = page.getByRole("banner").getByRole("link", { name: "EstateAssistant home" });
    await expect(logo).toHaveAttribute("href", "/");
    await logo.click();
    await expect(page, `logo on ${path}`).toHaveURL(/\/$/);
  }
});

test("payments are off: no checkout, no old plans, and the sample company isn't metered", async ({ page }) => {
  await signUp(page, `Bill Co ${stamp}`);
  // Owners see Plan & usage (free items and the coming choices); nothing can be bought yet.
  await expect(page.getByRole("link", { name: "Plan & usage" }).first()).toBeVisible();
  expect((await api(page, "POST", "/api/billing/checkout", { plan: "per_item" })).status).toBe(404);
  expect((await api(page, "POST", "/api/billing/checkout", { plan: "professional" })).status).toBe(404);
  expect((await api(page, "POST", "/api/billing/overage", { allowed: true })).status).toBe(404);
  await signInDemo(page);
  await page.goto("/dashboard");
  await expect(page.getByTestId("free-usage")).toHaveCount(0);
});
