/**
 * Admin onboarding without a company: create → confirm by email → sign in;
 * existing accounts reused untouched; password reset; unapproved and revoked
 * accounts refused.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "ea-onboard-"));
process.env.DATA_DIR = dataDir;
process.env.AI_PROVIDER = "mock";
process.env.DEMO_SEED = "false";
process.env.EMAIL_TRANSPORT = "outbox";
process.env.PLATFORM_ADMIN_EMAILS = "new-admin@admins.test,reuse@admins.test,revoke-me@admins.test";
delete process.env.RESEND_API_KEY;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

let repo: import("@/lib/db/repository").Repository;
let accounts: typeof import("@/lib/services/accounts");
let access: typeof import("@/lib/admin/access");
const ORIGIN = "http://localhost:3000";

beforeAll(async () => {
  repo = await (await import("@/lib/db")).getRepo();
  accounts = await import("@/lib/services/accounts");
  access = await import("@/lib/admin/access");
});

async function latestToken(to: string, pathPart: string) {
  const mails = (await repo.selectRows("email_outbox", { match: { to } })).filter((m) => m.link.includes(pathPart)).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  return new URL(mails[0].link).searchParams.get("token")!;
}

describe("admin onboarding", () => {
  it("creates a company-free account that can't sign in until the email is confirmed", async () => {
    const r = await accounts.createAdminAccount({ name: "New Admin", email: "New-Admin@admins.test", password: "first-password-1" }, ORIGIN);
    expect(r).toMatchObject({ status: "created", verified: false, emailConfigured: true });
    const [user] = await repo.selectRows("users", { match: { email: "new-admin@admins.test" } });
    expect(await repo.countRows("memberships", { match: { user_id: user.id } })).toBe(0); // no company
    await expect(accounts.adminSignIn("new-admin@admins.test", "first-password-1", ORIGIN)).rejects.toThrow(/Confirm your email/);
    await accounts.consumeEmailVerification(await latestToken("new-admin@admins.test", "/admin/verify"), { currentPassword: "first-password-1" });
    const ok = await accounts.adminSignIn("new-admin@admins.test", "first-password-1", ORIGIN);
    expect(ok.orgId).toBeNull();
    await expect(accounts.adminSignIn("new-admin@admins.test", "wrong-password", ORIGIN)).rejects.toThrow(/incorrect/);
  });

  it("refuses unapproved addresses, and verified customers without a grant", async () => {
    await expect(accounts.createAdminAccount({ name: "X", email: "someone@else.test", password: "some-password-1" }, ORIGIN)).rejects.toThrow(/isn't approved/);
    const { user } = await accounts.signUp({ company: "Cust Co", name: "Cust", email: "cust@customers.test", password: "cust-password-1" });
    await accounts.sendVerificationEmail(user, ORIGIN);
    await accounts.consumeEmailVerification(await latestToken("cust@customers.test", "/verify-email"), { currentPassword: "cust-password-1" });
    await expect(accounts.adminSignIn("cust@customers.test", "cust-password-1", ORIGIN)).rejects.toThrow(/doesn't have admin access/);
  });

  it("reuses an existing account without changing its password or data", async () => {
    const { user, company } = await accounts.signUp({ company: "Reuse Co", name: "Reuse", email: "reuse@admins.test", password: "original-password-1" });
    const r = await accounts.createAdminAccount({ name: "Someone Else", email: "reuse@admins.test", password: "attacker-password-1" }, ORIGIN);
    expect(r.status).toBe("exists");
    const after = (await repo.getRow("users", user.id))!;
    expect(after.name).toBe("Reuse");
    expect(await accounts.adminSignIn("reuse@admins.test", "attacker-password-1", ORIGIN).catch((e) => e.message)).toMatch(/incorrect/);
    await accounts.consumeEmailVerification(await latestToken("reuse@admins.test", "/admin/verify"), { currentPassword: "original-password-1" });
    const ok = await accounts.adminSignIn("reuse@admins.test", "original-password-1", ORIGIN);
    expect(ok.orgId).toBe(company.id); // keeps their company too
  });

  it("resets a password with an emailed one-time link and ends old sessions", async () => {
    const [user] = await repo.selectRows("users", { match: { email: "new-admin@admins.test" } });
    await repo.insertRow("sessions", { token_hash: "old-session", user_id: user.id, org_id: null, expires_at: new Date(Date.now() + 3600_000).toISOString() });
    await accounts.requestPasswordReset("new-admin@admins.test", ORIGIN, "admin");
    const token = await latestToken("new-admin@admins.test", "/admin/reset");
    await accounts.resetPassword(token, "second-password-2");
    await expect(accounts.resetPassword(token, "third-password-3")).rejects.toThrow(/expired or was already used/);
    expect(await repo.countRows("sessions", { match: { user_id: user.id } })).toBe(0);
    await expect(accounts.adminSignIn("new-admin@admins.test", "first-password-1", ORIGIN)).rejects.toThrow(/incorrect/);
    expect((await accounts.adminSignIn("new-admin@admins.test", "second-password-2", ORIGIN)).user.id).toBe(user.id);
    // Unknown addresses get the same quiet answer (nothing sent).
    await expect(accounts.requestPasswordReset("nobody@nowhere.test", ORIGIN, "admin")).resolves.toEqual({ ok: true });
    expect(await repo.countRows("email_outbox", { match: { to: "nobody@nowhere.test" } })).toBe(0);
  });

  it("revoked administrators can't sign in", async () => {
    await accounts.createAdminAccount({ name: "Rev", email: "revoke-me@admins.test", password: "revoke-password-1" }, ORIGIN);
    await accounts.consumeEmailVerification(await latestToken("revoke-me@admins.test", "/admin/verify"), { currentPassword: "revoke-password-1" });
    await accounts.adminSignIn("revoke-me@admins.test", "revoke-password-1", ORIGIN);
    await access.revokePlatformAdmin("revoke-me@admins.test", { userId: null, email: "tester" });
    await expect(accounts.adminSignIn("revoke-me@admins.test", "revoke-password-1", ORIGIN)).rejects.toThrow(/doesn't have admin access/);
  });
});
