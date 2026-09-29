import { devices, expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { api, fixtures, signInDemo, trackConsoleErrors } from "./helpers";

const stamp = Date.now();
const owner = { company: `Acme Estates ${stamp}`, name: "Olivia Owner", email: `owner-${stamp}@acme.test`, password: "correct-horse-battery" };
const staffEmail = `staff-${stamp}@acme.test`;

async function waitForItems(page: Page, saleId: string, done: (items: { status: string }[]) => boolean) {
  await expect
    .poll(async () => {
      const { body } = await api(page, "GET", `/api/sales/${saleId}/items`);
      return done(body.items ?? []);
    }, { timeout: 60_000, intervals: [1000] })
    .toBe(true);
}

test("company flow: signup → trial → invite → bulk import → analyze → bulk approve → estimate PDF → phone selling → settlement", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const errors = trackConsoleErrors(page);

  // Sign up: a new company on a 14-day trial, with me as owner.
  await page.goto("/signup");
  await page.getByLabel("Company name").fill(owner.company);
  await page.getByLabel("Your name").fill(owner.name);
  await page.getByLabel("Work email").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Start free trial" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByTestId("current-company")).toHaveText(owner.company);
  await page.goto("/billing");
  await expect(page.getByText(/Trial · 14 days left/)).toBeVisible();

  // Invite a staff member (demo mode shows the link instead of emailing it).
  await page.goto("/team");
  await page.getByLabel("Email", { exact: true }).fill(staffEmail);
  await page.getByLabel("Role", { exact: true }).selectOption("staff");
  await page.getByRole("button", { name: "Send invite" }).click();
  const inviteLink = await page.getByTestId("invite-link").getByRole("link").getAttribute("href");
  expect(inviteLink).toContain("/invite/");

  const phone = await browser.newContext({ ...devices["Pixel 7"] });
  const staff = await phone.newPage();
  await staff.goto(new URL(inviteLink!).pathname);
  await staff.getByLabel("Your name").fill("Sam Staff");
  await staff.getByLabel("Choose a password").fill("another-long-password");
  await staff.getByRole("button", { name: "Join the team" }).click();
  await expect(staff).toHaveURL(/\/dashboard/);
  await page.reload();
  await expect(page.getByTestId("members")).toContainText("Sam Staff");

  // Create a sale and bulk-import photos, splitting them into three items.
  await page.goto("/sales/new");
  await page.getByLabel("Sale name").fill("Acme Big House");
  await page.getByLabel("Client (optional)").fill("The Parkers");
  await page.getByRole("button", { name: "Create sale" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Acme Big House" })).toBeVisible();
  const saleId = page.url().split("/sales/")[1].split(/[/?]/)[0];

  await page.goto(`/sales/${saleId}/import`);
  await page.getByTestId("import-input").setInputFiles(fixtures.map((f, i) => ({ name: `IMG_000${i}.jpg`, mimeType: "image/jpeg", buffer: readFileSync(f) })));
  await expect(page.getByTestId("import-summary")).toContainText("3 photos →");
  // Photos taken together form one group; split so each is its own item.
  while ((await page.getByTestId("import-summary").innerText()).includes("→ 1 items") || (await page.getByTestId("import-summary").innerText()).includes("→ 2 items")) {
    await page.getByRole("button", { name: /Start a new item at/ }).first().click();
  }
  await expect(page.getByTestId("import-summary")).toContainText("3 photos → 3 items");
  await page.getByTestId("import-start").click();
  await expect(page.getByTestId("import-progress")).toContainText("3 of 3 photos · 3 of 3 items", { timeout: 60_000 });
  await page.getByRole("button", { name: "Analyze 3 items" }).click();
  await expect(page).toHaveURL(new RegExp(`/sales/${saleId}$`));
  await waitForItems(page, saleId, (items) => items.length === 3 && items.every((i) => i.status === "needs_review"));

  // Price two items and resolve their checks; leave one unresolved.
  const { body } = await api(page, "GET", `/api/sales/${saleId}/items`);
  const ids: string[] = body.items.sort((a: { item_number: number }, b: { item_number: number }) => a.item_number - b.item_number).map((i: { id: string }) => i.id);
  for (const [n, id] of ids.entries()) {
    const patch = n < 2 ? { draft_price: 40 + n * 20, missing_information: [] } : { draft_price: 25 };
    expect((await api(page, "PATCH", `/api/items/${id}`, patch)).status).toBe(200);
  }

  // Bulk approve: only items that pass every check; the rest are listed with reasons.
  await page.goto(`/sales/${saleId}`);
  await page.getByLabel("Select all items on this page").check();
  await page.getByLabel("Bulk action").selectOption("approve");
  await page.getByTestId("bulk-bar").getByRole("button", { name: "Apply" }).click();
  await expect(page.getByTestId("bulk-skipped")).toContainText("1 skipped");
  await expect(page.getByRole("tab", { name: /Approved/ })).toContainText("2");

  // Estimate and client report PDF.
  await page.goto(`/sales/${saleId}/estimate`);
  await expect(page.getByTestId("estimate-summary")).toContainText("Expected sales");
  await expect(page.getByTestId("estimate-net")).toHaveText(/\$\d/);
  const [pdf] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download PDF" }).click()]);
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
  await page.goto(`/sales/${saleId}/estimate/report`);
  await expect(page.getByTestId("client-report")).toContainText("The Parkers");

  // Staff can't see estimates, but can sell on a phone.
  await staff.goto(`/sales/${saleId}/estimate`);
  await expect(staff).toHaveURL(/denied=1/);
  await staff.goto(`/sales/${saleId}/sell`);
  await staff.getByTestId("sell-search").fill("1");
  const panel = staff.getByTestId("sell-panel");
  await expect(panel).toContainText("Tag $40");
  await panel.getByRole("radio", { name: "cash" }).click();
  await panel.getByRole("button", { name: /Mark sold/ }).click();
  await expect(staff.getByTestId("recent-sales-list")).toContainText("$40");
  expect(await staff.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  // Selling it again is refused.
  expect((await api(staff, "POST", `/api/items/${ids[0]}/sell`, { quantity: 1, payment_method: "cash", sale_day: 1 })).status).toBe(409);

  // Settlement: leftovers go to a buyout, then the client is owed gross − commission − fees.
  await page.goto(`/sales/${saleId}/settlement`);
  await page.getByLabel("What happens to them").selectOption("buyout");
  await page.getByRole("button", { name: "Create lot" }).click();
  await page.getByLabel("Amount received").fill("20");
  await page.getByRole("button", { name: "Close lot" }).click();
  await expect(page.getByTestId("settlement-summary")).toContainText("$60"); // $40 sale + $20 buyout
  await expect(page.getByTestId("settlement-net")).toHaveText("$39"); // $60 − 35% commission, no fees
  const [csv] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "CSV", exact: true }).click()]);
  expect(csv.suggestedFilename()).toMatch(/settlement.*\.csv$/);

  await phone.close();
  expect(errors).toEqual([]);
});

test("the trial allowance stops new analysis with a clear message; manual work continues", async ({ page }) => {
  await page.goto("/signup");
  await page.getByLabel("Company name").fill(`Limit Co ${stamp}`);
  await page.getByLabel("Your name").fill("Lee Limit");
  await page.getByLabel("Work email").fill(`limit-${stamp}@limit.test`);
  await page.getByLabel("Password").fill("limit-password-123");
  await page.getByRole("button", { name: "Start free trial" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  const sale = await api(page, "POST", "/api/sales", { name: "Limit Sale" });
  const saleId = sale.body.sale.id;

  const statuses: number[] = [];
  let lastError = "";
  for (let n = 0; n < 5; n++) {
    const created = await api(page, "POST", `/api/sales/${saleId}/items`, { client_request_id: `limit-item-${stamp}-${n}`, quick_label: "lamp" });
    const itemId = created.body.item.id;
    const up = await page.request.post(`/api/items/${itemId}/photos`, { multipart: { file: { name: "a.jpg", mimeType: "image/jpeg", buffer: readFileSync(fixtures[0]) }, client_upload_id: `limit-${stamp}-${n}` } });
    expect(up.ok()).toBeTruthy();
    const res = await api(page, "POST", `/api/items/${itemId}/analyze`);
    statuses.push(res.status);
    if (res.status !== 200) lastError = res.body.error;
  }
  expect(statuses.slice(0, 4)).toEqual([202, 202, 202, 202]); // E2E trial allowance = 4
  expect(statuses[4]).toBe(402);
  expect(lastError).toMatch(/trial includes 4 analyzed items/i);
  expect(lastError).toMatch(/price items manually/i);

  // Manual pricing still works over the limit.
  const items = (await api(page, "GET", `/api/sales/${saleId}/items`)).body.items;
  expect((await api(page, "PATCH", `/api/items/${items[items.length - 1].id}`, { draft_price: 12 })).status).toBe(200);
  await page.goto("/billing");
  await expect(page.getByTestId("usage-count")).toContainText("4");
});

test("companies can't see each other's sales, items or photos", async ({ page, browser }) => {
  // Company A: the demo company.
  await signInDemo(page);
  await page.goto("/dashboard");
  const saleHref = await page.getByRole("link", { name: /Maple Street Estate Sale/ }).first().getAttribute("href");
  const saleId = saleHref!.split("/sales/")[1];
  const items = (await api(page, "GET", `/api/sales/${saleId}/items`)).body.items;
  const itemId = items[0].id;
  const photo = (await api(page, "GET", `/api/items/${itemId}`)).body.photos?.[0];

  // Company B: a fresh signup in another browser.
  const other = await browser.newContext();
  const b = await other.newPage();
  await b.goto("/signup");
  await b.getByLabel("Company name").fill(`Other Co ${stamp}`);
  await b.getByLabel("Your name").fill("Owen Other");
  await b.getByLabel("Work email").fill(`other-${stamp}@other.test`);
  await b.getByLabel("Password").fill("other-password-123");
  await b.getByRole("button", { name: "Start free trial" }).click();
  await expect(b).toHaveURL(/\/dashboard/);
  await expect(b.getByText("Maple Street Estate Sale")).toHaveCount(0);

  expect((await api(b, "GET", `/api/sales/${saleId}/items`)).status).toBe(404);
  expect((await api(b, "GET", `/api/items/${itemId}`)).status).toBe(404);
  expect((await api(b, "PATCH", `/api/items/${itemId}`, { draft_price: 1 })).status).toBe(404);
  expect((await api(b, "POST", `/api/sales/${saleId}/bulk`, { ids: [itemId], action: "approve" })).status).toBe(404);
  if (photo) expect((await b.request.get(`/api/photos/${photo.id}`)).status()).toBe(404);
  await b.goto(`/sales/${saleId}`);
  await expect(b.getByRole("heading", { name: "Not found" })).toBeVisible();
  await expect(b.getByText("Maple Street Estate Sale")).toHaveCount(0);
  await other.close();
});
