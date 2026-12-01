import { expect, test, type Browser, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { E2E_ADMIN_EMAILS } from "../../playwright.config";
import { api, emailedLink, fixtures } from "./helpers";

test.describe.configure({ mode: "serial" });

const stamp = Date.now();
const ADMINS = E2E_ADMIN_EMAILS.split(",").map((e) => e.trim().toLowerCase());
const PASSWORD = "admin-test-password-1";

async function signUp(browser: Browser, email: string, company: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/signup");
  await page.getByLabel("Business name").fill(company);
  await page.getByLabel("Your name").fill(email.split("@")[0]);
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/projects\/new/);
  return page;
}

async function confirmEmail(page: Page, email: string) {
  await page.goto(await emailedLink(email, "/verify-email"));
  await page.getByTestId("confirm-email").click();
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByTestId("confirm-email").click();
  await expect(page).toHaveURL(/\/dashboard/);
}

const adminLink = (page: Page) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Admin", exact: true });
async function expectNoAdmin(page: Page) {
  await page.goto("/dashboard");
  await expect(adminLink(page)).toHaveCount(0);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
}

const pages: Page[] = [];

test("each approved address gets the dashboard only after confirming its email", async ({ browser }) => {
  for (const [n, email] of ADMINS.entries()) {
    const page = await signUp(browser, email, `Admin Home ${n} ${stamp}`);
    // Typing an approved address into sign-up isn't enough.
    await expectNoAdmin(page);
    await page.goto("/dashboard");
    await expect(page.getByTestId("admin-pending-notice")).toBeVisible();
    expect((await api(page, "POST", "/api/admin/access", { email: "x@y.test" })).status).toBe(404);
    await confirmEmail(page, email);
    await expect(adminLink(page)).toBeVisible();
    await adminLink(page).click();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    pages.push(page);
  }
  // All three see the same dashboard numbers.
  const counts = await Promise.all(pages.map(async (p) => (await p.goto("/admin"), p.getByTestId("stat-businesses").innerText())));
  expect(new Set(counts).size).toBe(1);
});

test("an existing customer can be granted access, and revoking ends an open session", async ({ browser }) => {
  const admin = pages[0];
  const customerEmail = `existing-${stamp}@customers.test`;
  const customer = await signUp(browser, customerEmail, `Existing Co ${stamp}`);
  await confirmEmail(customer, customerEmail);
  await expectNoAdmin(customer);
  const project = (await api(customer, "POST", "/api/sales", { name: `Support Case ${stamp}` })).body.sale;

  // Grant from the dashboard; the same account (and session) gets access.
  await admin.goto("/admin/access");
  await admin.getByLabel("Email address").fill(customerEmail);
  await admin.getByTestId("grant-admin").click();
  await expect(admin.getByText("now has admin access")).toBeVisible();
  await customer.goto("/dashboard");
  await expect(adminLink(customer)).toBeVisible();
  await customer.goto("/admin/users");
  await expect(customer.getByRole("heading", { name: "Users" })).toBeVisible();

  // Support view of a project is read-only and audited.
  await admin.goto(`/admin/projects?q=${encodeURIComponent(`Support Case ${stamp}`)}`);
  await expect(admin.getByTestId("result-count")).toHaveText("1 result");
  await admin.getByRole("link", { name: `Support Case ${stamp}` }).click();
  await expect(admin).toHaveURL(new RegExp(`/admin/projects/${project.id}$`));
  await admin.goto(`/admin/access?q=${encodeURIComponent(customerEmail)}`);
  await expect(admin.getByTestId("audit-table")).toContainText("Granted admin access");
  await admin.goto(`/admin/access?q=${encodeURIComponent(`Support Case ${stamp}`)}`);
  await expect(admin.getByTestId("audit-table")).toContainText("Viewed a project");

  // Revoke: the customer's already-open session loses access on its next request.
  await admin.goto("/admin/access");
  admin.once("dialog", (d) => d.accept());
  await admin.getByTestId("admins-table").getByRole("row", { name: new RegExp(customerEmail) }).getByRole("button", { name: "Revoke" }).click();
  await expect(admin.getByTestId("admins-table").getByRole("row", { name: new RegExp(customerEmail) })).toContainText("Revoked");
  await expectNoAdmin(customer);
  expect((await api(customer, "POST", "/api/admin/access", { email: "x@y.test" })).status).toBe(404);
  await admin.goto(`/admin/access?q=${encodeURIComponent(customerEmail)}`);
  await expect(admin.getByTestId("audit-table")).toContainText("Revoked admin access");
});

test("pending grants, customers and company owners can't reach admin pages, endpoints or other businesses' files", async ({ browser }) => {
  const admin = pages[0];
  const pendingEmail = `pending-${stamp}@customers.test`;
  await admin.goto("/admin/access");
  await admin.getByLabel("Email address").fill(pendingEmail);
  await admin.getByTestId("grant-admin").click();
  await expect(admin.getByText(/Access is pending/)).toBeVisible();
  const pending = await signUp(browser, pendingEmail, `Pending Co ${stamp}`); // never confirms
  await expectNoAdmin(pending);

  // A company owner with a photo, and another company owner.
  const owner = await signUp(browser, `owner-${stamp}@customers.test`, `Owner Co ${stamp}`);
  const sale = (await api(owner, "POST", "/api/sales", { name: "Private project" })).body.sale;
  const item = (await api(owner, "POST", `/api/sales/${sale.id}/items`, { client_request_id: `adm-${stamp}`, quick_label: "lamp" })).body.item;
  const up = await owner.request.post(`/api/items/${item.id}/photos`, { multipart: { file: { name: "a.jpg", mimeType: "image/jpeg", buffer: readFileSync(fixtures[0]) }, client_upload_id: `adm-up-${stamp}` } });
  const photoId = (await up.json()).photo.id;
  const other = await signUp(browser, `other-${stamp}@customers.test`, `Other Co ${stamp}`);

  for (const who of [pending, owner, other]) {
    for (const p of ["/admin", "/admin/businesses", "/admin/users", `/admin/projects/${sale.id}`, "/admin/access"]) {
      await who.goto(p);
      await expect(who.getByRole("heading", { name: "Not found" }), p).toBeVisible();
    }
    expect((await who.request.get(`/api/admin/photos/${photoId}`)).status()).toBe(404);
    expect((await api(who, "POST", "/api/admin/access", { email: pendingEmail })).status).toBe(404);
    expect((await api(who, "DELETE", "/api/admin/access", { email: ADMINS[1] })).status).toBe(404);
  }
  expect((await other.request.get(`/api/photos/${photoId}`)).status()).toBe(404); // another business's file
  expect((await admin.request.get(`/api/admin/photos/${photoId}`)).status()).toBe(200); // admins can, for support
});

test("sample data never appears; empty states, filters and pagination work; mobile fits", async () => {
  const admin = pages[0];
  for (const [p, q] of [["/admin/businesses", "Heritage"], ["/admin/projects", "Maple Street"], ["/admin/users", "heritage-demo"]] as const) {
    await admin.goto(`${p}?q=${encodeURIComponent(q)}`);
    await expect(admin.getByTestId("result-count")).toHaveText("0 results");
  }
  await admin.goto("/admin");
  await expect(admin.getByText("Heritage Estate Services")).toHaveCount(0);
  // Payments are off in tests. No revenue figure is shown, because the totals aren't known here.
  await expect(admin.getByTestId("revenue-note")).toContainText("Payments are currently disabled. Revenue reporting is not yet available here.");
  await expect(admin.getByTestId("revenue-note")).toContainText("not EstateAssistant revenue");
  await expect(admin.getByTestId("revenue-note")).not.toContainText("$");
  await admin.goto("/admin/sales-records?from=2099-01-01");
  await expect(admin.getByText("No customer-recorded sales match these filters.")).toBeVisible();
  await admin.goto("/admin/users?page=999");
  await expect(admin.getByText(/Page \d+ of \d+|results?/).first()).toBeVisible();
  await admin.goto(`/admin/businesses?q=${stamp}&from=2000-01-01`);
  expect(Number((await admin.getByTestId("result-count").innerText()).split(" ")[0])).toBeGreaterThanOrEqual(5);

  await admin.setViewportSize({ width: 375, height: 812 });
  for (const p of ["/admin", "/admin/businesses", "/admin/projects", "/admin/ai", "/admin/access"]) {
    await admin.goto(p);
    expect(await admin.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), p).toBeLessThanOrEqual(0);
  }
});

test("a pre-created account: the mailbox owner replaces the password and the pre-creator is signed out", async ({ browser }) => {
  const email = `pre-created-${stamp}@customers.test`;
  const preCreator = await signUp(browser, email, `Shell ${stamp}`);
  const owner = await (await browser.newContext()).newPage();
  await owner.goto(await emailedLink(email, "/verify-email"));
  await owner.getByTestId("confirm-email").click();
  await expect(owner.getByTestId("account-proof-notice")).toBeVisible();
  await owner.getByLabel("Password").fill("not-the-password");
  await owner.getByTestId("confirm-email").click();
  await expect(owner.getByText("That password isn't correct.")).toBeVisible();
  await owner.getByTestId("account-proof-replace").click();
  await owner.getByLabel("New password").fill("owner-new-password-1");
  await owner.getByTestId("confirm-email").click();
  await expect(owner).toHaveURL(/\/signin/);
  await preCreator.goto("/dashboard");
  await expect(preCreator).toHaveURL(/\/signin/);
  await preCreator.getByLabel("Email").fill(email);
  await preCreator.getByLabel("Password").fill(PASSWORD);
  await preCreator.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(preCreator.getByText("Email or password is incorrect.")).toBeVisible();
  await owner.getByLabel("Email").fill(email);
  await owner.getByLabel("Password").fill("owner-new-password-1");
  await owner.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(owner).toHaveURL(/\/dashboard\?verified=1$/);
  await expect(owner.getByRole("navigation", { name: "Main" })).toBeVisible();
});

test("a magic link asks an unconfirmed account for its password, then signs in", async ({ browser }) => {
  const email = `magic-owner-${stamp}@customers.test`;
  const first = await signUp(browser, email, `Magic ${stamp}`);
  expect((await api(first, "POST", "/api/auth/magic", { email })).status).toBe(200);
  const page = await (await browser.newContext()).newPage();
  await page.goto(await emailedLink(email, "/magic"));
  await page.getByRole("button", { name: "Sign in to EstateAssistant" }).click();
  await expect(page.getByTestId("account-proof-notice")).toBeVisible();
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in to EstateAssistant" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
});
