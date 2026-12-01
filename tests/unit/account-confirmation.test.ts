/**
 * Pre-created accounts: anyone can sign up with someone else's address, so a
 * delivered link alone must never confirm an account that has a password. The
 * link holder has to know that password or replace it, which ends the
 * pre-creator's access. Admin access is the priority case.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "ea-confirm-"));
process.env.DATA_DIR = dataDir;
process.env.AI_PROVIDER = "mock";
process.env.DEMO_SEED = "false";
process.env.EMAIL_TRANSPORT = "outbox";
process.env.PLATFORM_ADMIN_EMAILS = "victim@admins.test,owner@admins.test,magic-victim@admins.test,fresh@admins.test,scoped@admins.test,retry@admins.test,google-only@admins.test";
delete process.env.RESEND_API_KEY;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

let repo: import("@/lib/db/repository").Repository;
let accounts: typeof import("@/lib/services/accounts");
let access: typeof import("@/lib/admin/access");
const ORIGIN = "http://localhost:3000";
const ATTACKER_PASSWORD = "attacker-password-1";
const OWNER_PASSWORD = "owner-chosen-password-1";

beforeAll(async () => {
  repo = await (await import("@/lib/db")).getRepo();
  accounts = await import("@/lib/services/accounts");
  access = await import("@/lib/admin/access");
});

const preCreate = (email: string) => accounts.signUp({ company: `Shell ${email}`, name: "Pre-creator", email, password: ATTACKER_PASSWORD });
const fresh = async (id: string) => (await repo.getRow("users", id))!;
const addSession = (userId: string, orgId: string | null, name: string) => repo.insertRow("sessions", { token_hash: name, user_id: userId, org_id: orgId, expires_at: new Date(Date.now() + 3600_000).toISOString() });

async function latestToken(to: string, pathPart: string) {
  const mails = (await repo.selectRows("email_outbox", { match: { to } })).filter((m) => m.link.includes(pathPart));
  return new URL(mails.at(-1)!.link).searchParams.get("token")!;
}

describe("confirming a pre-created account", () => {
  it("a verification link alone doesn't confirm it, or use the link up", async () => {
    const { user, company } = await preCreate("victim@admins.test");
    await addSession(user.id, company.id, "attacker-session");
    // The pre-creator can ask for the link themselves; it goes to the real owner.
    await accounts.adminSignIn(user.email, ATTACKER_PASSWORD, ORIGIN).catch(() => null);
    const token = await latestToken(user.email, "/admin/verify");

    await expect(accounts.consumeEmailVerification(token)).rejects.toMatchObject({ status: accounts.ACCOUNT_PROOF_REQUIRED });
    expect((await fresh(user.id)).email_verified_at).toBeFalsy();
    expect(await access.isPlatformAdminUser(await fresh(user.id))).toBe(false);

    // A wrong guess changes nothing either; the owner can still finish from the same link.
    await expect(accounts.consumeEmailVerification(token, { currentPassword: "not-the-password" })).rejects.toMatchObject({ status: 401 });
    expect((await fresh(user.id)).email_verified_at).toBeFalsy();

    // The real owner doesn't know the password, so they replace it.
    await accounts.consumeEmailVerification(token, { newPassword: OWNER_PASSWORD });
    const after = await fresh(user.id);
    expect(after.email_verified_at).toBeTruthy();
    expect(await access.isPlatformAdminUser(after)).toBe(true);

    // The pre-creator's password and open session are gone, for customer and admin sign-in.
    await expect(accounts.signInWithPassword(user.email, ATTACKER_PASSWORD)).rejects.toThrow(/incorrect/);
    await expect(accounts.adminSignIn(user.email, ATTACKER_PASSWORD, ORIGIN)).rejects.toThrow(/incorrect/);
    expect(await repo.countRows("sessions", { match: { user_id: user.id } })).toBe(0);
    expect((await accounts.adminSignIn(user.email, OWNER_PASSWORD, ORIGIN)).user.id).toBe(user.id);
    // The link worked once.
    await expect(accounts.consumeEmailVerification(token, { newPassword: "another-password-1" })).rejects.toThrow(/expired or was already used/);
  });

  it("the person who set the password keeps it and their sessions by entering it", async () => {
    const { user, company } = await accounts.signUp({ company: "Real Co", name: "Owner", email: "owner@admins.test", password: OWNER_PASSWORD });
    await addSession(user.id, company.id, "owner-session");
    await accounts.sendVerificationEmail(user, ORIGIN, "admin");
    await accounts.consumeEmailVerification(await latestToken(user.email, "/admin/verify"), { currentPassword: OWNER_PASSWORD });
    const after = await fresh(user.id);
    expect(after.email_verified_at).toBeTruthy();
    expect(after.password_hash).toBe(user.password_hash);
    expect(await repo.countRows("sessions", { match: { user_id: user.id } })).toBe(1);
    expect(await access.isPlatformAdminUser(after)).toBe(true);
  });

  it("createAdminAccount on an unconfirmed account can't turn on the pre-creator's password", async () => {
    const { user } = await preCreate("scoped@admins.test");
    const result = await accounts.createAdminAccount({ name: "Real Admin", email: user.email, password: "typed-on-the-form-1" }, ORIGIN);
    expect(result).toMatchObject({ status: "exists", verified: false });
    const token = await latestToken(user.email, "/admin/verify");
    await expect(accounts.consumeEmailVerification(token)).rejects.toMatchObject({ status: accounts.ACCOUNT_PROOF_REQUIRED });
    // The password typed on the form was never saved, so it isn't accepted here.
    await expect(accounts.consumeEmailVerification(token, { currentPassword: "typed-on-the-form-1" })).rejects.toMatchObject({ status: 401 });
    expect(await access.isPlatformAdminUser(await fresh(user.id))).toBe(false);
    await accounts.consumeEmailVerification(token, { newPassword: "typed-on-the-form-1" });
    await expect(accounts.adminSignIn(user.email, ATTACKER_PASSWORD, ORIGIN)).rejects.toThrow(/incorrect/);
    expect((await accounts.adminSignIn(user.email, "typed-on-the-form-1", ORIGIN)).user.id).toBe(user.id);
  });

  it("limits password tries on one link", async () => {
    const { user } = await preCreate("retry@admins.test");
    await accounts.sendVerificationEmail(user, ORIGIN, "admin");
    const token = await latestToken(user.email, "/admin/verify");
    for (let i = 0; i < 5; i++) await expect(accounts.consumeEmailVerification(token, { currentPassword: `guess-${i}` })).rejects.toMatchObject({ status: 401 });
    await expect(accounts.consumeEmailVerification(token, { currentPassword: "guess-6" })).rejects.toMatchObject({ status: 429 });
    // Replacing the password stays open: it needs the mailbox, not a guess.
    await accounts.consumeEmailVerification(token, { newPassword: OWNER_PASSWORD });
    expect((await fresh(user.id)).email_verified_at).toBeTruthy();
  });
});

describe("magic links", () => {
  it("won't sign in to or confirm an unconfirmed password account without proof", async () => {
    const { user, company } = await preCreate("magic-victim@admins.test");
    await addSession(user.id, company.id, "attacker-magic-session");
    await accounts.requestMagicLink(user.email, ORIGIN);
    const token = await latestToken(user.email, "/magic");

    await expect(accounts.consumeMagicLink(token)).rejects.toMatchObject({ status: accounts.ACCOUNT_PROOF_REQUIRED });
    expect((await fresh(user.id)).email_verified_at).toBeFalsy();

    const { user: signedIn, orgId } = await accounts.consumeMagicLink(token, { newPassword: OWNER_PASSWORD });
    expect(signedIn.email_verified_at).toBeTruthy();
    expect(orgId).toBe(company.id);
    expect(await repo.countRows("sessions", { match: { user_id: user.id } })).toBe(0);
    await expect(accounts.signInWithPassword(user.email, ATTACKER_PASSWORD)).rejects.toThrow(/incorrect/);
    await expect(accounts.consumeMagicLink(token, { newPassword: OWNER_PASSWORD })).rejects.toThrow(/expired or was already used/);
  });

  it("the owner can confirm with their password, and a confirmed account needs no proof", async () => {
    const { user } = await accounts.signUp({ company: "Link Co", name: "Linker", email: "linker@customers.test", password: OWNER_PASSWORD });
    await accounts.requestMagicLink(user.email, ORIGIN);
    const first = await accounts.consumeMagicLink(await latestToken(user.email, "/magic"), { currentPassword: OWNER_PASSWORD });
    expect(first.user.email_verified_at).toBeTruthy();
    expect(first.user.password_hash).toBe(user.password_hash);

    await accounts.requestMagicLink(user.email, ORIGIN);
    const second = await accounts.consumeMagicLink(await latestToken(user.email, "/magic"));
    expect(second.user.id).toBe(user.id);
  });

  it("a link that was never delivered signs in but still doesn't confirm", async () => {
    const { user } = await preCreate("undelivered@customers.test");
    const { hashToken, newToken } = await import("@/lib/auth/crypto");
    const token = newToken();
    await repo.insertRow("login_tokens", { user_id: user.id, token_hash: hashToken(token), expires_at: new Date(Date.now() + 3600_000).toISOString(), used_at: null, purpose: "login", email_delivered: false });
    const { user: signedIn } = await accounts.consumeMagicLink(token);
    expect(signedIn.email_verified_at).toBeFalsy();
  });
});

describe("accounts with nothing to take over", () => {
  it("an account with no password confirms from the link alone", async () => {
    const user = await repo.insertRow("users", { email: "google-only@admins.test", name: "Google Only", password_hash: null, is_platform_admin: false, email_verified_at: null, last_login_at: null });
    await accounts.sendVerificationEmail(user, ORIGIN, "admin");
    await accounts.consumeEmailVerification(await latestToken(user.email, "/admin/verify"));
    expect(await access.isPlatformAdminUser(await fresh(user.id))).toBe(true);
  });

  it("an already confirmed account isn't asked again and keeps its password", async () => {
    const { user } = await accounts.signUp({ company: "Done Co", name: "Done", email: "done@customers.test", password: OWNER_PASSWORD });
    await accounts.sendVerificationEmail(user, ORIGIN);
    const token = await latestToken(user.email, "/verify-email");
    await accounts.sendVerificationEmail(user, ORIGIN);
    await accounts.consumeEmailVerification(await latestToken(user.email, "/verify-email"), { currentPassword: OWNER_PASSWORD });
    const after = await accounts.consumeEmailVerification(token, { newPassword: "must-be-ignored-1" });
    expect(after.password_hash).toBe(user.password_hash);
  });
});

describe("password reset remains a full remedy", () => {
  it("replaces the password, ends sessions and other links, and confirms the address", async () => {
    const { user, company } = await preCreate("fresh@admins.test");
    await addSession(user.id, company.id, "attacker-reset-session");
    await accounts.sendVerificationEmail(user, ORIGIN, "admin");
    const pendingLink = await latestToken(user.email, "/admin/verify");
    await accounts.requestPasswordReset(user.email, ORIGIN, "admin");
    await accounts.resetPassword(await latestToken(user.email, "/admin/reset"), OWNER_PASSWORD);
    const after = await fresh(user.id);
    expect(after.email_verified_at).toBeTruthy();
    expect(await access.isPlatformAdminUser(after)).toBe(true);
    expect(await repo.countRows("sessions", { match: { user_id: user.id } })).toBe(0);
    await expect(accounts.signInWithPassword(user.email, ATTACKER_PASSWORD)).rejects.toThrow(/incorrect/);
    await expect(accounts.consumeEmailVerification(pendingLink, { currentPassword: OWNER_PASSWORD })).rejects.toThrow(/expired or was already used/);
  });
});
