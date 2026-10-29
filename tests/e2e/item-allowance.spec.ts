import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { api, createSale, fixtures, trackConsoleErrors } from "./helpers";

const stamp = Date.now();

async function signUp(page: Page, company: string) {
  await page.goto("/signup");
  await page.getByLabel("Business name").fill(company);
  await page.getByLabel("Your name").fill("Paula Plan");
  await page.getByLabel("Work email").fill(`${company.replace(/\W+/g, "-").toLowerCase()}@allowance.test`);
  await page.getByLabel("Password").fill("allowance-password");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/projects\/new/);
}

/** Create an item with one photo through the same APIs the app uses. */
async function itemWithPhoto(page: Page, saleId: string, n: number) {
  const created = await api(page, "POST", `/api/sales/${saleId}/items`, { client_request_id: `allowance-${stamp}-${n}`, quick_label: `lamp ${n}` });
  expect(created.status).toBe(201);
  const id = created.body.item.id as string;
  const res = await page.request.post(`/api/items/${id}/photos`, {
    multipart: { file: { name: `p${n}.jpg`, mimeType: "image/jpeg", buffer: readFileSync(fixtures[n % fixtures.length]) }, client_upload_id: `u-${stamp}-${n}` },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return id;
}

test("Plan & usage: 100 free items, then a billing choice — payments aren't connected yet", async ({ page }) => {
  test.setTimeout(480_000);
  const errors = trackConsoleErrors(page);
  await signUp(page, `Allowance Co ${stamp}`);
  const saleId = await createSale(page, "Allowance House");

  // A new business starts at 0 of 100, with the two choices explained but not selectable.
  await expect(page.getByTestId("free-usage")).toContainText("0 of 100 free items used");
  await page.getByRole("link", { name: "Plan & usage" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Plan & usage" })).toBeVisible();
  await expect(page.getByTestId("usage-count")).toHaveText(/0 of 100\s*free items used/);
  await expect(page.getByTestId("choice-per_item")).toContainText("$0.10 per item");
  await expect(page.getByTestId("choice-unlimited")).toContainText("$99/month");
  for (const b of await page.getByRole("button", { name: "Available soon" }).all()) await expect(b).toBeDisabled();
  await expect(page.getByTestId("billing-coming")).toContainText("Billing setup is coming soon");
  expect((await api(page, "POST", "/api/billing/checkout", { plan: "unlimited" })).status).toBe(404); // payments off

  // 101 items; analyze 100 at once (one has three photos: still one item).
  const ids: string[] = [];
  for (let n = 0; n < 101; n++) ids.push(await itemWithPhoto(page, saleId, n));
  for (let p = 1; p < 3; p++) {
    const res = await page.request.post(`/api/items/${ids[0]}/photos`, { multipart: { file: { name: `extra${p}.jpg`, mimeType: "image/jpeg", buffer: readFileSync(fixtures[p]) }, client_upload_id: `x-${stamp}-${p}` } });
    expect(res.ok()).toBeTruthy();
  }
  const bulk = await api(page, "POST", `/api/sales/${saleId}/bulk`, { ids: ids.slice(0, 100), action: "analyze" });
  expect(bulk.status).toBe(200);
  expect(bulk.body.affected).toBe(100);
  await expect
    .poll(async () => ((await api(page, "GET", `/api/sales/${saleId}/items`)).body.items as { status: string }[]).filter((i) => i.status === "needs_review").length, { timeout: 330_000, intervals: [2000] })
    .toBe(100);

  // The 100th succeeded; the header now asks for a choice and Plan & usage shows 100 of 100.
  await page.goto("/dashboard");
  await expect(page.getByTestId("free-limit-notice")).toContainText("You've used your 100 free items");
  await page.getByRole("link", { name: "See options" }).click();
  await expect(page.getByTestId("usage-count")).toHaveText(/100 of 100\s*free items used/);
  await expect(page.getByRole("heading", { name: "Choose how to continue" })).toBeVisible();

  // The 101st needs a billing choice; nothing is half-started and existing work stays available.
  const blocked = await api(page, "POST", `/api/items/${ids[100]}/analyze`);
  expect(blocked.status).toBe(402);
  expect(blocked.body.error).toMatch(/pay-per-item \(\$0\.10 each\) or unlimited \(\$99\/month\)/);
  expect((await api(page, "GET", `/api/items/${ids[100]}`)).body.item.status).toBe("draft");
  expect((await api(page, "PATCH", `/api/items/${ids[5]}`, { draft_price: 15 })).status).toBe(200);
  // Re-analyzing an item that already counted is still allowed, and free.
  expect((await api(page, "POST", `/api/items/${ids[1]}/analyze`)).status).toBe(202); // accepted and queued
  await page.goto(`/sales/${saleId}`);
  await expect(page.getByText("Allowance House").first()).toBeVisible();

  expect(errors.filter((e) => !/402|Payment Required/.test(e))).toEqual([]);
});
