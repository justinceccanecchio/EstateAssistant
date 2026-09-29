import { expect, test } from "@playwright/test";
import { api, trackConsoleErrors } from "./helpers";

test("@responsive home: opens without redirect, New Sale / View Sales / recent sale links work, no overflow", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await page.goto("/");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "Prepare your next estate sale." })).toBeVisible();
  await expect(page.getByText("Organize item photos, review suggested prices, and print your sale tags.")).toBeVisible();
  const newSale = page.getByRole("link", { name: "New Sale" });
  await expect(newSale).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  const recent = page.getByTestId("recent-sales").getByRole("link");
  await expect(recent.first()).toContainText(/\d+ items?/);
  const firstName = (await recent.first().locator("span.truncate").innerText()).trim();

  await newSale.click();
  await expect(page).toHaveURL(/\/sales\/new$/);
  await expect(page.getByLabel("Sale name")).toBeVisible();

  await page.goto("/");
  await page.getByRole("link", { name: "View Sales" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto("/");
  await recent.first().click();
  await expect(page.getByRole("heading", { level: 1, name: firstName })).toBeVisible();
  // The app logo returns Home.
  await page.getByRole("link", { name: "EstateAssistant" }).first().click();
  await expect(page).toHaveURL(/\/$/);
  expect(errors, errors.join("\n")).toEqual([]);
});

test("home: shows at most three recent sales, and a friendly empty state when there are none", async ({ page }) => {
  for (const name of ["Alpha Sale", "Beta Sale", "Gamma Sale"]) await api(page, "POST", "/api/sales", { name });
  await page.goto("/");
  await expect(page.getByTestId("recent-sales").getByRole("link")).toHaveCount(3);
  await expect(page.getByRole("link", { name: /See all 4 sales/ })).toBeVisible();

  // Remove every sale to see the empty state.
  await page.goto("/dashboard");
  const ids = await page.locator('a[href^="/sales/"]').evaluateAll((as) =>
    [...new Set(as.map((a) => a.getAttribute("href")!).filter((h) => /^\/sales\/[0-9a-f-]{36}$/.test(h)))],
  );
  for (const href of ids) expect((await api(page, "DELETE", `/api${href}`)).status).toBe(200);
  await page.goto("/");
  await expect(page.getByTestId("home-empty")).toContainText("No sales yet");
  await expect(page.getByRole("link", { name: "New Sale" })).toBeVisible();

  // Restore the sample sale (clearly labeled) for the other tests.
  await page.getByRole("button", { name: "Open sample sale" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Maple Street Estate Sale" })).toBeVisible();
  await page.goto("/");
  await expect(page.getByTestId("recent-sales")).toContainText("Demo data");
});
