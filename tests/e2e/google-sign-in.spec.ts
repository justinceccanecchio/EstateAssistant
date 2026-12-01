import { expect, test, type Browser, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { E2E_GOOGLE_ADMIN, FAKE_GOOGLE_PORT } from "../../playwright.config";
import { api, emailedLink, trackConsoleErrors } from "./helpers";

const stamp = Date.now();
const nextIdentity = (identity: Record<string, unknown>) => fetch(`http://localhost:${FAKE_GOOGLE_PORT}/__next`, { method: "POST", body: JSON.stringify(identity) });
const googleButton = (page: Page) => page.getByRole("link", { name: "Continue with Google" });
const db = () => JSON.parse(readFileSync(path.join(process.cwd(), ".data-e2e", "db.json"), "utf8")) as { users: { id: string; email: string; password_hash: string | null }[]; workspaces: { id: string; name: string }[]; memberships: { user_id: string; org_id: string }[]; external_identities: { user_id: string; subject: string }[] };
const fresh = async (browser: Browser) => (await browser.newContext()).newPage();

test("the button follows Google's branding on sign-in and sign-up, and only asks for basic information", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  for (const url of ["/signin", "/signup", "/admin/signin"]) {
    await page.goto(url);
    await expect(googleButton(page)).toBeVisible();
    const style = await googleButton(page).evaluate((el) => {
      const s = getComputedStyle(el);
      const icon = el.querySelector("svg")!;
      return { bg: s.backgroundColor, color: s.color, border: `${s.borderTopWidth} ${s.borderTopColor}`, size: s.fontSize, line: s.lineHeight, weight: s.fontWeight, font: s.fontFamily, left: s.paddingLeft, right: s.paddingRight, gap: getComputedStyle(icon).marginRight, box: s.boxSizing };
    });
    expect(style).toMatchObject({ bg: "rgb(255, 255, 255)", color: "rgb(31, 31, 31)", border: "1px rgb(116, 119, 117)", size: "14px", line: "20px", weight: "500", left: "12px", right: "12px", gap: "10px", box: "border-box" });
    expect(style.font).toMatch(/Google.?Sans/i);
  }
  await nextIdentity({ sub: `scope-${stamp}`, email: `scope-${stamp}@gmail.test`, email_verified: true, name: "Scope" });
  await page.goto("/signin");
  await googleButton(page).click();
  await expect(page).toHaveURL(/\/signup\/google/);
  const sent = await (await fetch(`http://localhost:${FAKE_GOOGLE_PORT}/__last`)).json();
  expect(sent.scope).toBe("openid email profile");
  expect(errors).toEqual([]);
});

test("new customer: business setup first, then a project; returning: same account, destination kept", async ({ browser }) => {
  const page = await fresh(browser);
  const email = `new-${stamp}@gmail.test`;
  const identity = { sub: `new-sub-${stamp}`, email, email_verified: true, name: "Nora New" };
  await nextIdentity(identity);
  await page.goto("/signup");
  await googleButton(page).click();

  await expect(page).toHaveURL(/\/signup\/google$/);
  await expect(page.getByLabel("Your name")).toHaveValue("Nora New");
  expect(db().users.some((u) => u.email === email)).toBe(false);
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page.getByText("Enter your business name")).toBeVisible();
  await page.getByLabel("Business name").fill(`Nora Estates ${stamp}`);
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page).toHaveURL(/\/projects\/new$/);
  await expect(page.getByLabel("Project name")).toBeVisible();

  const after = db();
  const user = after.users.find((u) => u.email === email)!;
  expect(after.external_identities.filter((i) => i.user_id === user.id).map((i) => i.subject)).toEqual([identity.sub]);
  const companies = after.workspaces.length;

  await api(page, "POST", "/api/auth/signout");
  await nextIdentity(identity);
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/signin\?next=%2Fsettings/);
  await googleButton(page).click();
  await expect(page).toHaveURL(/\/settings$/);
  expect(db().workspaces.length).toBe(companies);
  expect(db().users.filter((u) => u.email === email).length).toBe(1);
  await page.context().close();
});

test("canceling and provider errors explain themselves; forged steps and unsafe destinations go nowhere", async ({ browser }) => {
  const page = await fresh(browser);
  await nextIdentity({ error: "access_denied" });
  await page.goto("/signin?next=%2Fsettings");
  await googleButton(page).click();
  await expect(page.getByTestId("google-notice")).toContainText("canceled");
  await expect(page).toHaveURL(/next=%2Fsettings/);

  await nextIdentity({ error: "server_error" });
  await page.goto("/signup");
  await googleButton(page).click();
  await expect(page).toHaveURL(/\/signup\?google=provider_error/);
  await expect(page.getByTestId("google-notice")).toContainText("couldn't complete");

  // A bad token shows the same friendly message and signs nobody in.
  await nextIdentity({ sub: `bad-${stamp}`, email: `bad-${stamp}@gmail.test`, email_verified: true, name: "Bad", mode: "tampered" });
  await page.goto("/signin");
  await googleButton(page).click();
  await expect(page.getByTestId("google-notice")).toContainText("couldn't complete");
  expect(db().users.some((u) => u.email === `bad-${stamp}@gmail.test`)).toBe(false);

  // A callback nobody started, and unknown notice text, are harmless.
  await page.goto("/api/auth/google/callback?code=forged&state=forged");
  await expect(page.getByTestId("google-notice")).toContainText("expired");
  await page.goto("/signin?google=%3Cscript%3Ealert(1)%3C/script%3E");
  await expect(page.getByTestId("google-notice")).toHaveCount(0);

  // Waiting steps need this browser's verified sign-in.
  await page.goto("/signup/google");
  await expect(page).toHaveURL(/\/signup\?google=expired/);
  await page.goto("/signin/link-google");
  await expect(page.getByRole("heading", { name: "Please start again" })).toBeVisible();
  expect((await api(page, "POST", "/api/auth/google/complete", { company: "Forged Co", name: "F" })).status).toBe(400);
  expect((await api(page, "POST", "/api/auth/google/link", { password: "whatever-pass" })).status).toBe(400);

  // An unsafe destination falls back to the normal one.
  const email = `redirect-${stamp}@gmail.test`;
  await nextIdentity({ sub: `redirect-${stamp}`, email, email_verified: true, name: "Rae" });
  await page.goto(`/api/auth/google/start?from=signup&next=${encodeURIComponent("//evil.test/x")}`);
  await page.getByLabel("Business name").fill(`Rae Estates ${stamp}`);
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page).toHaveURL(/localhost:\d+\/projects\/new$/);
  await page.context().close();
});

test("a matching email needs proof: nothing happens without it, and the account stays as it was", async ({ browser }) => {
  const owner = await fresh(browser);
  const email = `existing-${stamp}@firm.test`;
  const password = "existing-password-1";
  await owner.goto("/signup");
  await owner.getByLabel("Business name").fill(`Existing Estates ${stamp}`);
  await owner.getByLabel("Your name").fill("Erin");
  await owner.getByLabel("Work email").fill(email);
  await owner.getByLabel("Password").fill(password);
  await owner.getByRole("button", { name: "Create account" }).click();
  await expect(owner).toHaveURL(/\/projects\/new/);
  await owner.context().close();
  const before = db();
  const user = before.users.find((u) => u.email === email)!;

  const page = await fresh(browser);
  const identity = { sub: `existing-sub-${stamp}`, email, email_verified: true, name: "Erin at Google" };
  await nextIdentity(identity);
  await page.goto("/signin?next=%2Fsettings");
  await googleButton(page).click();
  await expect(page).toHaveURL(/\/signin\/link-google$/);
  await expect(page.getByRole("heading", { name: "You already have an account" })).toBeVisible();

  // No session yet: protected pages still ask for sign-in.
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/signin/);
  await page.goto("/signin/link-google");

  await page.getByLabel("Your EstateAssistant password").fill("not-the-password-1");
  await page.getByRole("button", { name: "Connect Google" }).click();
  await expect(page.getByText("That password isn't correct.")).toBeVisible();
  expect(db().external_identities.some((i) => i.user_id === user.id)).toBe(false);

  await page.getByLabel("Your EstateAssistant password").fill(password);
  await page.getByRole("button", { name: "Connect Google" }).click();
  await expect(page).toHaveURL(/\/settings$/);

  const after = db();
  expect(after.external_identities.filter((i) => i.user_id === user.id).map((i) => i.subject)).toEqual([identity.sub]);
  expect(after.workspaces.length).toBe(before.workspaces.length);
  expect(after.memberships.filter((m) => m.user_id === user.id)).toEqual(before.memberships.filter((m) => m.user_id === user.id));

  // Password sign-in still works, and Google now goes straight in.
  await api(page, "POST", "/api/auth/signout");
  await page.goto("/signin");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await api(page, "POST", "/api/auth/signout");
  await nextIdentity(identity);
  await page.goto("/signin");
  await googleButton(page).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.context().close();
});

test("the emailed proof works in the same browser only, and a claim ends the earlier holder's access", async ({ browser }) => {
  const email = `mailproof-${stamp}@firm.test`;
  const setup = await fresh(browser);
  await setup.goto("/signup");
  await setup.getByLabel("Business name").fill(`Mailproof ${stamp}`);
  await setup.getByLabel("Your name").fill("Mo");
  await setup.getByLabel("Work email").fill(email);
  await setup.getByLabel("Password").fill("mailproof-password-1");
  await setup.getByRole("button", { name: "Create account" }).click();
  await expect(setup).toHaveURL(/\/projects\/new/);
  expect((await api(setup, "POST", "/api/team/invites", { email: `second-${stamp}@firm.test`, role: "staff" })).status).toBeLessThan(300);

  const page = await fresh(browser);
  await nextIdentity({ sub: `mailproof-sub-${stamp}`, email, email_verified: true, name: "Mo" });
  await page.goto("/signin");
  await googleButton(page).click();
  await page.getByRole("button", { name: "Email me a link instead" }).click();
  await expect(page.getByTestId("link-email-sent")).toBeVisible();
  const link = await emailedLink(email, "/signin/link-google");

  const other = await fresh(browser);
  await other.goto(link);
  await expect(other.getByRole("heading", { name: "Please start again" })).toBeVisible();
  await other.context().close();

  await page.goto(link);
  // The person is told exactly what happens before anything changes.
  await expect(page.getByTestId("claim-warning")).toContainText("removes the current password");
  await setup.goto("/dashboard");
  await expect(setup).toHaveURL(/\/dashboard/);
  await page.getByRole("button", { name: "Remove password and connect Google" }).click();
  await expect(page).toHaveURL(/\/team\?review=access/);
  await expect(page.getByTestId("review-access")).toBeVisible();
  await expect(page.getByText(`second-${stamp}@firm.test`)).toBeVisible();

  // The earlier holder's session and password no longer work.
  await setup.goto("/dashboard");
  await expect(setup).toHaveURL(/\/signin/);
  await setup.getByLabel("Email", { exact: true }).fill(email);
  await setup.getByLabel("Password").fill("mailproof-password-1");
  await setup.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(setup.getByText("Email or password is incorrect.")).toBeVisible();
  await setup.context().close();

  // The rightful owner comes back through Google, to the same business.
  await api(page, "POST", "/api/auth/signout");
  await nextIdentity({ sub: `mailproof-sub-${stamp}`, email, email_verified: true, name: "Mo" });
  await page.goto("/signin");
  await googleButton(page).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.context().close();
});

test("an approved admin gets no business and no admin access until the emailed confirmation", async ({ browser }) => {
  const page = await fresh(browser);
  const identity = { sub: `admin-sub-${stamp}`, email: E2E_GOOGLE_ADMIN, email_verified: true, name: "Gale Admin" };
  const companies = db().workspaces.length;
  await nextIdentity(identity);
  await page.goto("/admin/signin");
  await googleButton(page).click();
  await expect(page).toHaveURL(/\/admin\/signin\?google=admin_confirm/);
  await expect(page.getByTestId("google-notice")).toContainText("admin access needs a separate step");
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/signin/);
  expect(db().workspaces.length).toBe(companies);

  await page.goto(await emailedLink(E2E_GOOGLE_ADMIN, "/admin/verify"));
  await page.getByRole("button", { name: /confirm/i }).click();
  await expect(page).toHaveURL(/\/admin\/signin/);

  await nextIdentity(identity);
  await page.goto("/admin/signin");
  await googleButton(page).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  const after = db();
  expect(after.workspaces.length).toBe(companies);
  expect(after.memberships.some((m) => m.user_id === after.users.find((u) => u.email === E2E_GOOGLE_ADMIN)!.id)).toBe(false);
  await page.context().close();
});

test("a customer gets no admin dashboard through Google", async ({ browser }) => {
  const page = await fresh(browser);
  await nextIdentity({ sub: `notadmin-${stamp}`, email: `notadmin-${stamp}@gmail.test`, email_verified: true, name: "Not Admin" });
  await page.goto("/admin/signin");
  await googleButton(page).click();
  await expect(page.getByTestId("google-notice")).toContainText("doesn't have admin access");
  await page.context().close();
});
