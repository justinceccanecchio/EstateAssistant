import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ONBOARD_EMAILS } from "../../playwright.config";
import { emailedLink } from "./helpers";

test.describe.configure({ mode: "serial" });

const ONBOARD = E2E_ONBOARD_EMAILS.split(",").map((e) => e.trim().toLowerCase());
const PASSWORD = "onboarding-password-1";
const stamp = Date.now();

async function adminSignIn(page: Page, email: string, password = PASSWORD) {
  await page.goto("/admin/signin");
  await expect(page.getByRole("heading", { name: "EstateAssistant admin" })).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function onboard(browser: Browser, email: string) {
  const page = await (await browser.newContext()).newPage();
  // 1. /admin while signed out → /admin/signin (once, no loop).
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/signin\?next=%2Fadmin$/);
  // 2–3. Create admin account: name, approved email, password. No company.
  await page.getByRole("link", { name: "Create admin account" }).click();
  await expect(page.getByRole("heading", { name: "Create admin account" })).toBeVisible();
  await page.getByLabel("Your name").fill(`Admin ${email.split("@")[0]}`);
  await page.getByLabel("Approved email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create admin account" }).click();
  await expect(page.getByTestId("create-result")).toContainText("Check your email");
  // Can't sign in before confirming.
  await adminSignIn(page, email);
  await expect(page.getByTestId("form-error")).toContainText("Confirm your email before signing in");
  // 4. One-time emailed link.
  const link = await emailedLink(email, "/admin/verify");
  await page.goto(link);
  await page.getByRole("button", { name: "Confirm my email" }).click();
  await expect(page.getByTestId("account-proof-notice")).toBeVisible(); // the link alone isn't enough
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Confirm my email" }).click();
  await expect(page).toHaveURL(/\/admin\/signin\?verified=1/);
  await expect(page.getByTestId("admin-signin-notice")).toContainText("Email confirmed");
  await page.goto(link); // used links don't work twice
  await page.getByRole("button", { name: "Confirm my email" }).click();
  await expect(page.getByText("This link has expired or was already used.", { exact: false })).toBeVisible();
  // 5. Sign in → /admin.
  await adminSignIn(page, email);
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByTestId("admin-identity")).toHaveText(email);
  await expect(page.getByRole("link", { name: "Your projects" })).toHaveCount(0); // no company needed
  return page;
}

const sessions: Page[] = [];

test("all three approved admins: create account, confirm email, sign in to /admin", async ({ browser }) => {
  for (const email of ONBOARD) sessions.push(await onboard(browser, email));
});

test("sign out, and sign in again with email and password", async () => {
  const page = sessions[0];
  await page.getByTestId("admin-sign-out").click();
  await expect(page).toHaveURL(/\/admin\/signin\?signedout=1/);
  await page.goto("/admin/users");
  await expect(page).toHaveURL(/\/admin\/signin/);
  await adminSignIn(page, ONBOARD[0]);
  await expect(page).toHaveURL(/\/admin$/);
});

test("password reset with a one-time emailed link", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/admin/signin");
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  await page.getByLabel("Email").fill(ONBOARD[1]);
  await page.getByRole("button", { name: "Email me a reset link" }).click();
  await expect(page.getByTestId("reset-sent")).toBeVisible();
  await page.goto(await emailedLink(ONBOARD[1], "/admin/reset"));
  await page.getByLabel("New password").fill("brand-new-password-2");
  await page.getByRole("button", { name: "Set new password" }).click();
  await expect(page.getByTestId("reset-done")).toBeVisible();
  // The old session was signed out; the old password no longer works; the new one does.
  await sessions[1].goto("/admin");
  await expect(sessions[1]).toHaveURL(/\/admin\/signin/);
  await adminSignIn(page, ONBOARD[1]);
  await expect(page.getByTestId("form-error")).toContainText("incorrect");
  await adminSignIn(page, ONBOARD[1], "brand-new-password-2");
  await expect(page).toHaveURL(/\/admin$/);
  sessions[1] = page;
});

test("unapproved addresses and customer accounts are refused", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/admin/create");
  await page.getByLabel("Your name").fill("Intruder");
  await page.getByLabel("Approved email").fill(`intruder-${stamp}@example.test`);
  await page.getByLabel("Password").fill("intruder-password-1");
  await page.getByRole("button", { name: "Create admin account" }).click();
  await expect(page.getByTestId("form-error")).toContainText("isn't approved");

  // A normal customer (company owner) can't use admin sign-in, and customer sign-in still works.
  const email = `customer-${stamp}@customers.test`;
  await page.goto("/signup");
  await page.getByLabel("Business name").fill(`Customer ${stamp}`);
  await page.getByLabel("Your name").fill("Cass");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password").fill("customer-password-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/projects\/new/);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
  const other = await (await browser.newContext()).newPage();
  await adminSignIn(other, email, "customer-password-1");
  await expect(other.getByTestId("form-error")).toContainText(/Confirm your email|doesn't have admin access/);
  await other.goto("/signin");
  await other.getByLabel("Email", { exact: true }).fill(email);
  await other.getByLabel("Password").fill("customer-password-1");
  await other.getByRole("button", { name: "Sign in" }).click();
  await expect(other).toHaveURL(/\/dashboard/);
});

test("revoking an admin ends their signed-in session", async () => {
  const [first, , third] = sessions;
  await first.goto("/admin/access");
  first.once("dialog", (d) => d.accept());
  await first.getByTestId("admins-table").getByRole("row", { name: new RegExp(ONBOARD[2]) }).getByRole("button", { name: "Revoke" }).click();
  await expect(first.getByTestId("admins-table").getByRole("row", { name: new RegExp(ONBOARD[2]) })).toContainText("Revoked");
  await third.goto("/admin");
  await expect(third.getByRole("heading", { name: "Not found" })).toBeVisible();
  expect((await third.request.post("/api/admin/access", { data: { email: "x@y.test" } })).status()).toBe(404);
});
