/**
 * Continue with Google: token validation through the real library against a local
 * stand-in for Google, and what each sign-in may do to accounts, companies and
 * admin access. Nothing here contacts Google.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { startFakeGoogle } from "../e2e/fake-google.mjs";
import { safeNext } from "@/lib/schemas-auth";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "ea-google-"));
const PORT = 3231;
Object.assign(process.env, {
  DATA_DIR: dataDir,
  AI_PROVIDER: "mock",
  DEMO_SEED: "false",
  EMAIL_TRANSPORT: "outbox",
  PLATFORM_ADMIN_EMAILS: "approved@admins.test",
  E2E: "1",
  GOOGLE_CLIENT_ID: "e2e-client-id",
  GOOGLE_CLIENT_SECRET: "e2e-client-value",
  GOOGLE_OIDC_ISSUER: `http://localhost:${PORT}`,
});
delete process.env.RESEND_API_KEY;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.VERCEL;

const ORIGIN = "http://localhost:3000";
let fake: Awaited<ReturnType<typeof startFakeGoogle>>;
let google: typeof import("@/lib/auth/google");
let svc: typeof import("@/lib/services/google-accounts");
let accounts: typeof import("@/lib/services/accounts");
let access: typeof import("@/lib/admin/access");
let repo: import("@/lib/db/repository").Repository;

beforeAll(async () => {
  fake = await startFakeGoogle(PORT);
  google = await import("@/lib/auth/google");
  svc = await import("@/lib/services/google-accounts");
  accounts = await import("@/lib/services/accounts");
  access = await import("@/lib/admin/access");
  repo = await (await import("@/lib/db")).getRepo();
});
afterAll(async () => {
  await fake.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const claims = (subject: string, email: string | null, over: Partial<import("@/lib/auth/google").GoogleClaims> = {}) => ({ subject, email, emailVerified: true, name: "Gia Google", ...over });

const counts = async () => ({
  users: await repo.countRows("users"),
  companies: (await repo.listWorkspaces()).length,
  memberships: await repo.countRows("memberships"),
  identities: await repo.countRows("external_identities"),
});

/** Run the real authorization round trip against the stand-in. */
async function roundTrip(identity: Record<string, unknown>, tweak?: (flow: import("@/lib/auth/google").GoogleFlow) => import("@/lib/auth/google").GoogleFlow) {
  await fetch(`${fake.issuer}/__next`, { method: "POST", body: JSON.stringify(identity) });
  const { url, flow } = await google.beginGoogleSignIn(ORIGIN, "/dashboard", "signin");
  const res = await fetch(url, { redirect: "manual" });
  return google.verifyGoogleCallback(new URL(res.headers.get("location")!), tweak ? tweak(flow) : flow);
}

const good = { sub: "sub-token", email: "Token@Gmail.test", email_verified: true, name: "Token Person" };

describe("Google token validation", () => {
  it("asks only for basic sign-in information, with state, nonce and PKCE", async () => {
    const { url } = await google.beginGoogleSignIn(ORIGIN, "/dashboard", "signin");
    const p = new URL(url).searchParams;
    expect(p.get("scope")).toBe("openid email profile");
    expect(p.get("response_type")).toBe("code");
    expect(p.get("redirect_uri")).toBe(`${ORIGIN}/api/auth/google/callback`);
    expect(p.get("state")).toBeTruthy();
    expect(p.get("nonce")).toBeTruthy();
    expect(p.get("code_challenge_method")).toBe("S256");
  });

  it("accepts a valid token and reads the stable subject", async () => {
    expect(await roundTrip(good)).toEqual({ subject: "sub-token", email: "token@gmail.test", emailVerified: true, name: "Token Person" });
  });

  it.each([
    ["signed with someone else's key", "bad_signature"],
    ["changed after signing", "tampered"],
    ["from another issuer", "wrong_iss"],
    ["meant for another app", "wrong_aud"],
    ["expired", "expired"],
    ["with the wrong nonce", "wrong_nonce"],
  ])("rejects a token %s", async (_label, mode) => {
    await expect(roundTrip({ ...good, mode })).rejects.toThrow();
  });

  it("rejects the wrong state and the wrong PKCE verifier", async () => {
    await expect(roundTrip(good, (f) => ({ ...f, state: "other-state" }))).rejects.toThrow();
    await expect(roundTrip(good, (f) => ({ ...f, verifier: "x".repeat(50) }))).rejects.toThrow();
  });

  it("ignores the test issuer on a deployment", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.resetModules();
    const fresh = await import("@/lib/auth/google");
    vi.stubGlobal("fetch", vi.fn(async (u: string | URL | Request) => {
      throw new Error(`fetch:${u instanceof Request ? u.url : u}`);
    }));
    await expect(fresh.beginGoogleSignIn(ORIGIN, "/dashboard", "signin")).rejects.toThrow();
    const called = (fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((c) => String(c[0] instanceof Request ? c[0].url : c[0]));
    expect(called.every((u) => u.startsWith("https://accounts.google.com/"))).toBe(true);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("never trusts a tampered flow cookie's destination", () => {
    const value = google.encodeFlow({ state: "s", nonce: "n", verifier: "v", next: "//evil.test", from: "signin" });
    expect(google.decodeFlow(value)?.next).toBe("/dashboard");
    expect(google.decodeFlow("not-a-cookie")).toBeNull();
  });
});

describe("destinations after sign-in", () => {
  it.each(["//evil.test", "/\\evil.test", "/\t/evil.test", "/\n/evil.test", "https://evil.test", "evil.test", "/api/auth/signout", "/x/../api/auth/signout", "/" + "a".repeat(400)])("refuses %j", (bad) => {
    expect(safeNext(bad)).toBe("/dashboard");
  });
  it("keeps same-site paths with their query", () => {
    expect(safeNext("/sales/abc?tab=items")).toBe("/sales/abc?tab=items");
    expect(safeNext("/admin", "/x")).toBe("/admin");
  });
});

/** A verified new customer through the setup step. */
async function newCustomer(subject: string, email: string, company = "Google Estates") {
  const first = await svc.resolveGoogleSignIn(claims(subject, email), "/dashboard", "customer", ORIGIN);
  if (first.kind !== "pending") throw new Error(`expected pending, got ${first.kind}`);
  return { first, done: await svc.completeGoogleSetup(first.token, { company, name: "Gia Google" }, ORIGIN) };
}

describe("new and returning customers", () => {
  it("asks a new customer for business setup, and creates nothing until then", async () => {
    const before = await counts();
    const out = await svc.resolveGoogleSignIn(claims("sub-new", "new@gmail.test"), "/projects/new", "customer", ORIGIN);
    expect(out).toMatchObject({ kind: "pending", redirect: "/signup/google" });
    expect(await counts()).toEqual(before);
  });

  it("creates one account, business and identity, storing the subject, and goes to a project", async () => {
    const before = await counts();
    const { done } = await newCustomer("sub-a", "a@gmail.test");
    expect(done).toMatchObject({ kind: "session", redirect: "/projects/new" });
    expect(await counts()).toEqual({ users: before.users + 1, companies: before.companies + 1, memberships: before.memberships + 1, identities: before.identities + 1 });
    const [identity] = await repo.selectRows("external_identities", { match: { subject: "sub-a" } });
    const user = (await repo.getRow("users", identity.user_id))!;
    expect(user).toMatchObject({ email: "a@gmail.test", password_hash: null, is_platform_admin: false, email_verified_at: null });
    const [m] = await repo.selectRows("memberships", { match: { user_id: user.id } });
    expect(m.role).toBe("owner");
    const company = (await repo.getWorkspace(m.org_id))!;
    expect(company).toMatchObject({ name: "Google Estates", plan: "trial", subscription_status: "trialing", stripe_customer_id: null });
  });

  it("returning: same account and business, no duplicates, destination kept", async () => {
    await newCustomer("sub-b", "b@gmail.test");
    const before = await counts();
    const again = await svc.resolveGoogleSignIn(claims("sub-b", "b@gmail.test"), "/sales/s1?tab=items", "customer", ORIGIN);
    expect(again).toMatchObject({ kind: "session", redirect: "/sales/s1?tab=items" });
    expect(await counts()).toEqual(before);
  });

  it("uses the subject, not the email: a changed Google email is still the same account", async () => {
    const { done } = await newCustomer("sub-c", "c@gmail.test");
    const again = await svc.resolveGoogleSignIn(claims("sub-c", "changed@gmail.test"), "/dashboard", "customer", ORIGIN);
    expect(again).toMatchObject({ kind: "session", userId: (done as { userId: string }).userId });
    const [identity] = await repo.selectRows("external_identities", { match: { subject: "sub-c" } });
    expect(identity.email).toBe("changed@gmail.test");
    expect((await repo.getRow("users", identity.user_id))!.email).toBe("c@gmail.test");
  });

  it("submitting setup twice, or at once, makes only one business", async () => {
    const first = await svc.resolveGoogleSignIn(claims("sub-d", "d@gmail.test"), "/dashboard", "customer", ORIGIN);
    if (first.kind !== "pending") throw new Error("expected pending");
    const before = await counts();
    const results = await Promise.allSettled([1, 2, 3].map(() => svc.completeGoogleSetup(first.token, { company: "Once Only", name: "D" }, ORIGIN)));
    expect(results.some((r) => r.status === "fulfilled" && r.value.kind === "session")).toBe(true);
    expect(await counts()).toEqual({ users: before.users + 1, companies: before.companies + 1, memberships: before.memberships + 1, identities: before.identities + 1 });
    await expect(svc.completeGoogleSetup(first.token, { company: "Again", name: "D" }, ORIGIN)).rejects.toThrow(/expired/);
    expect((await counts()).companies).toBe(before.companies + 1);
  });

  it("the database layer returns the existing account for a repeat", async () => {
    const input = { subject: "sub-e", email: "e@gmail.test", name: "E", company: { name: "E Co", settings: accounts.defaultCompanySettings() } };
    const [one, two] = await Promise.all([repo.createGoogleAccount(input), repo.createGoogleAccount(input)]);
    expect([one.outcome, two.outcome].sort()).toEqual(["created", "existing"]);
    expect(two.userId).toBe(one.userId);
  });

  it("refuses an email Google hasn't verified, or no email", async () => {
    const before = await counts();
    expect(await svc.resolveGoogleSignIn(claims("sub-f", "f@gmail.test", { emailVerified: false }), "/dashboard", "customer", ORIGIN)).toMatchObject({ kind: "notice", code: "email_unverified" });
    expect(await svc.resolveGoogleSignIn(claims("sub-f", null), "/dashboard", "customer", ORIGIN)).toMatchObject({ kind: "notice", code: "email_unverified" });
    expect(await counts()).toEqual(before);
  });

  it("an expired setup can't be finished", async () => {
    const first = await svc.resolveGoogleSignIn(claims("sub-g", "g@gmail.test"), "/dashboard", "customer", ORIGIN);
    if (first.kind !== "pending") throw new Error("expected pending");
    const [row] = await repo.selectRows("pending_identities", { match: { subject: "sub-g" } });
    await repo.updateRow("pending_identities", row.id, { expires_at: new Date(Date.now() - 1000).toISOString() });
    await expect(svc.completeGoogleSetup(first.token, { company: "Late", name: "G" }, ORIGIN)).rejects.toThrow(/expired/);
    await expect(svc.completeGoogleSetup(undefined, { company: "None", name: "G" }, ORIGIN)).rejects.toThrow(/expired/);
  });

  it("someone removed from their company doesn't get a new business", async () => {
    const { done } = await newCustomer("sub-h", "h@gmail.test");
    const userId = (done as { userId: string }).userId;
    await repo.deleteRows("memberships", { user_id: userId });
    const before = await counts();
    expect(await svc.resolveGoogleSignIn(claims("sub-h", "h@gmail.test"), "/dashboard", "customer", ORIGIN)).toMatchObject({ kind: "notice", code: "no_company" });
    expect(await counts()).toEqual(before);
  });
});

describe("linking an existing account", () => {
  const PASSWORD = "existing-password-1";
  const existingAccount = (email: string) => accounts.signUp({ company: "Password Estates", name: "Pat", email, password: PASSWORD });
  const pendingLink = async (subject: string, email: string, next = "/sales/x") => {
    const out = await svc.resolveGoogleSignIn(claims(subject, email), next, "customer", ORIGIN);
    if (out.kind !== "pending") throw new Error(`expected pending, got ${JSON.stringify(out)}`);
    expect(out.redirect).toBe("/signin/link-google");
    return out.token;
  };

  it("a matching email alone neither signs in nor links", async () => {
    const { user } = await existingAccount("match@firm.test");
    const before = await counts();
    await pendingLink("sub-m1", "match@firm.test");
    expect(await counts()).toEqual(before);
    expect(await repo.selectRows("external_identities", { match: { user_id: user.id } })).toEqual([]);
    expect(await repo.countRows("sessions", { match: { user_id: user.id } })).toBe(0);
  });

  it("the password proves it; everything the account owned stays the same", async () => {
    const { user, company } = await existingAccount("pw@firm.test");
    const token = await pendingLink("sub-m2", "pw@firm.test");
    await expect(svc.linkWithPassword(token, "wrong-password-1", ORIGIN)).rejects.toThrow(/isn't correct/);
    expect(await repo.selectRows("external_identities", { match: { user_id: user.id } })).toEqual([]);
    const before = await counts();
    const out = await svc.linkWithPassword(token, PASSWORD, ORIGIN);
    expect(out).toMatchObject({ kind: "session", userId: user.id, orgId: company.id, redirect: "/sales/x" });
    expect(await counts()).toEqual({ ...before, identities: before.identities + 1 });
    expect((await repo.getRow("users", user.id))!.password_hash).toBe(user.password_hash);
    expect((await accounts.signInWithPassword("pw@firm.test", PASSWORD)).user.id).toBe(user.id);
    // Next time the subject alone signs in.
    expect(await svc.resolveGoogleSignIn(claims("sub-m2", "pw@firm.test"), "/dashboard", "customer", ORIGIN)).toMatchObject({ kind: "session", userId: user.id });
  });

  it("stops after too many wrong passwords", async () => {
    await existingAccount("limit@firm.test");
    const token = await pendingLink("sub-m3", "limit@firm.test");
    for (let i = 0; i < 5; i++) await expect(svc.linkWithPassword(token, "wrong-password-1", ORIGIN)).rejects.toThrow(/isn't correct/);
    await expect(svc.linkWithPassword(token, PASSWORD, ORIGIN)).rejects.toThrow(/Too many/);
    await expect(svc.linkWithPassword(token, PASSWORD, ORIGIN)).rejects.toThrow(/expired/);
  });

  const emailedProof = async (to: string) => {
    const rows = await repo.selectRows("email_outbox", { match: { to } });
    return new URL(rows.at(-1)!.link).searchParams.get("proof")!;
  };

  it("an emailed link proves it only together with this browser's sign-in", async () => {
    const { user } = await existingAccount("mail@firm.test");
    await repo.updateRow("users", user.id, { email_verified_at: new Date().toISOString() });
    const token = await pendingLink("sub-m4", "mail@firm.test");
    await svc.sendLinkProof(token, ORIGIN);
    const proof = await emailedProof("mail@firm.test");
    await expect(svc.confirmLinkProof(undefined, proof, ORIGIN)).rejects.toThrow(/expired/);
    await expect(svc.confirmLinkProof(token, "not-the-proof-token", ORIGIN)).rejects.toThrow(/expired|different browser/);
    expect(await svc.confirmLinkProof(token, proof, ORIGIN)).toMatchObject({ kind: "session", userId: user.id });
    // A verified account keeps its password, and the link works once.
    expect((await repo.getRow("users", user.id))!.password_hash).toBe(user.password_hash);
    await expect(svc.confirmLinkProof(token, proof, ORIGIN)).rejects.toThrow(/expired/);
  });

  const unconfirmedWithProof = async (email: string, subject: string) => {
    const { user } = await existingAccount(email);
    await repo.insertRow("sessions", { token_hash: `session-${subject}`, user_id: user.id, org_id: null, expires_at: new Date(Date.now() + 86_400_000).toISOString() });
    const token = await pendingLink(subject, email);
    await svc.sendLinkProof(token, ORIGIN);
    return { user, token, proof: await emailedProof(email) };
  };

  it("a pre-created account's holder loses all access when the mailbox owner claims it", async () => {
    const { user, token, proof } = await unconfirmedWithProof("precreated@firm.test", "sub-m5b");
    const reset = await repo.insertRow("login_tokens", { user_id: user.id, token_hash: "reset-m5b", expires_at: new Date(Date.now() + 86_400_000).toISOString(), used_at: null, purpose: "reset_password", email_delivered: true });
    const before = await repo.selectRows("memberships", { match: { user_id: user.id } });
    expect(await svc.confirmLinkProof(token, proof, ORIGIN)).toMatchObject({ kind: "session", userId: user.id, orgId: before[0].org_id });
    const after = (await repo.getRow("users", user.id))!;
    expect(after.password_hash).toBeNull();
    expect(after.email_verified_at).toBeTruthy();
    expect(await repo.countRows("sessions", { match: { user_id: user.id } })).toBe(0);
    expect((await repo.getRow("login_tokens", reset.id))!.used_at).toBeTruthy();
    await expect(accounts.signInWithPassword("precreated@firm.test", PASSWORD)).rejects.toThrow();
    await expect(accounts.resetPassword("reset-m5b", "attacker-password-2")).rejects.toThrow();
    // The business stays, and the rightful owner signs in with Google from now on.
    expect(await repo.selectRows("memberships", { match: { user_id: user.id } })).toEqual(before);
    expect(await svc.resolveGoogleSignIn(claims("sub-m5b", "precreated@firm.test"), "/dashboard", "customer", ORIGIN)).toMatchObject({ kind: "session", userId: user.id });
  });

  it("after a claim, people already on the team are sent for review, not removed", async () => {
    const { user, token, proof } = await unconfirmedWithProof("review@firm.test", "sub-m5r");
    const [{ org_id }] = await repo.selectRows("memberships", { match: { user_id: user.id } });
    const other = await repo.insertRow("users", { email: "second@firm.test", name: "Second", password_hash: null, is_platform_admin: false, email_verified_at: null, last_login_at: null });
    await repo.insertRow("memberships", { org_id, user_id: other.id, role: "admin" });
    expect(await svc.confirmLinkProof(token, proof, ORIGIN)).toMatchObject({ kind: "session", redirect: "/team?review=access" });
    expect(await repo.countRows("memberships", { match: { org_id } })).toBe(2);
  });

  it("a claim alone needs no review when nobody else is on the team", async () => {
    const { token, proof } = await unconfirmedWithProof("alone@firm.test", "sub-m5s");
    expect(await svc.confirmLinkProof(token, proof, ORIGIN)).toMatchObject({ redirect: "/sales/x" });
  });

  it("a refused claim changes nothing", async () => {
    const { user, token, proof } = await unconfirmedWithProof("refused@firm.test", "sub-m5c");
    // Another Google account gets connected in the meantime.
    expect(await repo.linkExternalIdentity({ user_id: user.id, provider: "google", subject: "sub-m5d", email: "refused@firm.test" })).toBe(true);
    await expect(svc.confirmLinkProof(token, proof, ORIGIN)).rejects.toThrow(/different Google account/);
    const after = (await repo.getRow("users", user.id))!;
    expect(after.password_hash).toBe(user.password_hash);
    expect(after.email_verified_at).toBeNull();
    expect(await repo.countRows("sessions", { match: { user_id: user.id } })).toBe(1);
    expect((await accounts.signInWithPassword("refused@firm.test", PASSWORD)).user.id).toBe(user.id);
  });

  it("a database failure during a claim changes nothing, and the link can still finish", async () => {
    const { user, token, proof } = await unconfirmedWithProof("dbfail@firm.test", "sub-m5e");
    const spy = vi.spyOn(repo, "claimAccountWithGoogle").mockRejectedValueOnce(new Error("database unavailable"));
    await expect(svc.confirmLinkProof(token, proof, ORIGIN)).rejects.toThrow("database unavailable");
    spy.mockRestore();
    expect((await repo.getRow("users", user.id))!.password_hash).toBe(user.password_hash);
    expect(await repo.countRows("sessions", { match: { user_id: user.id } })).toBe(1);
    expect(await svc.confirmLinkProof(token, proof, ORIGIN)).toMatchObject({ kind: "session", userId: user.id });
    expect((await repo.getRow("users", user.id))!.password_hash).toBeNull();
  });

  it("a confirmed account keeps its password and sessions through the emailed link", async () => {
    const { user } = await existingAccount("confirmed@firm.test");
    const confirmedAt = new Date().toISOString();
    await repo.updateRow("users", user.id, { email_verified_at: confirmedAt });
    await repo.insertRow("sessions", { token_hash: "session-m5f", user_id: user.id, org_id: null, expires_at: new Date(Date.now() + 86_400_000).toISOString() });
    const token = await pendingLink("sub-m5f", "confirmed@firm.test");
    await svc.sendLinkProof(token, ORIGIN);
    await svc.confirmLinkProof(token, await emailedProof("confirmed@firm.test"), ORIGIN);
    const after = (await repo.getRow("users", user.id))!;
    expect(after.password_hash).toBe(user.password_hash);
    expect(after.email_verified_at).toBe(confirmedAt);
    expect(await repo.countRows("sessions", { match: { user_id: user.id } })).toBe(1);
  });

  it("connecting Google never confirms an account; the emailed confirmation still needs the password", async () => {
    const { user } = await existingAccount("both@firm.test");
    await svc.linkWithPassword(await pendingLink("sub-m5x", "both@firm.test"), PASSWORD, ORIGIN);
    await accounts.sendVerificationEmail(user, ORIGIN, "admin");
    const [mail] = (await repo.selectRows("email_outbox", { match: { to: "both@firm.test" } })).filter((m) => m.link.includes("/admin/verify"));
    const token = new URL(mail.link).searchParams.get("token")!;
    await expect(accounts.consumeEmailVerification(token)).rejects.toMatchObject({ status: accounts.ACCOUNT_PROOF_REQUIRED });
    expect((await repo.getRow("users", user.id))!.email_verified_at).toBeNull();
    await accounts.consumeEmailVerification(token, { currentPassword: PASSWORD });
    expect((await repo.getRow("users", user.id))!.email_verified_at).toBeTruthy();
  });

  it("the password route never changes the password", async () => {
    const { user } = await existingAccount("pwkeeps@firm.test");
    await svc.linkWithPassword(await pendingLink("sub-m5g", "pwkeeps@firm.test"), PASSWORD, ORIGIN);
    const after = (await repo.getRow("users", user.id))!;
    expect(after.password_hash).toBe(user.password_hash);
    expect(after.email_verified_at).toBeNull();
  });

  it("the waiting sign-in, its cookie and the emailed link share one lifetime", async () => {
    await existingAccount("lifetime@firm.test");
    const out = await svc.resolveGoogleSignIn(claims("sub-m5h", "lifetime@firm.test"), "/dashboard", "customer", ORIGIN);
    if (out.kind !== "pending") throw new Error("expected pending");
    const [row] = await repo.selectRows("pending_identities", { match: { subject: "sub-m5h" } });
    expect(out.expiresAt).toBe(row.expires_at);
    expect(new Date(out.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(30 * 60_000);
    expect(new Date(out.expiresAt).getTime() - Date.now()).toBeGreaterThan(29 * 60_000);
    await repo.updateRow("pending_identities", row.id, { expires_at: new Date(Date.now() + 60_000).toISOString() });
    const { expiresAt } = await svc.sendLinkProof(out.token, ORIGIN);
    const [refreshed] = await repo.selectRows("pending_identities", { match: { subject: "sub-m5h" } });
    expect(expiresAt).toBe(refreshed.expires_at);
    expect(new Date(expiresAt).getTime() - Date.now()).toBeGreaterThan(29 * 60_000);
    const mail = (await repo.selectRows("email_outbox", { match: { to: "lifetime@firm.test" } })).at(-1)!;
    expect(mail.link).toContain("proof=");
  });

  it("an emailed link ends when the waiting sign-in ends", async () => {
    const { token, proof, user } = await unconfirmedWithProof("expired@firm.test", "sub-m5i");
    const [row] = await repo.selectRows("pending_identities", { match: { subject: "sub-m5i" } });
    await repo.updateRow("pending_identities", row.id, { expires_at: new Date(Date.now() - 1000).toISOString() });
    await expect(svc.confirmLinkProof(token, proof, ORIGIN)).rejects.toThrow(/expired/);
    expect(await repo.selectRows("external_identities", { match: { user_id: user.id } })).toEqual([]);
  });

  it("an account connected to one Google account can't be claimed by another", async () => {
    const { user } = await existingAccount("taken@firm.test");
    const token = await pendingLink("sub-m6", "taken@firm.test");
    await svc.linkWithPassword(token, PASSWORD, ORIGIN);
    expect(await svc.resolveGoogleSignIn(claims("sub-m7", "taken@firm.test"), "/dashboard", "customer", ORIGIN)).toMatchObject({ kind: "notice", code: "other_google" });
    expect(await repo.linkExternalIdentity({ user_id: user.id, provider: "google", subject: "sub-m7", email: "taken@firm.test" })).toBe(false);
  });

  it("an email that appears during setup moves to the proof step", async () => {
    const first = await svc.resolveGoogleSignIn(claims("sub-m8", "race@firm.test"), "/dashboard", "customer", ORIGIN);
    if (first.kind !== "pending") throw new Error("expected pending");
    const { company } = await existingAccount("race@firm.test");
    const before = await counts();
    const out = await svc.completeGoogleSetup(first.token, { company: "Second", name: "R" }, ORIGIN);
    expect(out).toMatchObject({ kind: "pending", redirect: "/signin/link-google" });
    expect(await counts()).toEqual(before);
    if (out.kind === "pending") expect(await svc.linkWithPassword(out.token, PASSWORD, ORIGIN)).toMatchObject({ kind: "session", orgId: company.id });
  });
});

describe("platform admins", () => {
  const ADMIN = "approved@admins.test";
  const actor = { userId: null, email: "root@admins.test" };
  const confirmLink = async (to: string) => {
    const rows = await repo.selectRows("email_outbox", { match: { to } });
    return new URL(rows.filter((r) => r.link.includes("/admin/verify")).at(-1)!.link).searchParams.get("token")!;
  };

  it("an approved address gets no business, and Google alone doesn't make an admin", async () => {
    const before = await counts();
    const out = await svc.resolveGoogleSignIn(claims("sub-admin", ADMIN), "/admin", "admin", ORIGIN);
    expect(out).toMatchObject({ kind: "notice", code: "admin_confirm" });
    expect(await counts()).toEqual({ users: before.users + 1, companies: before.companies, memberships: before.memberships, identities: before.identities + 1 });
    const user = (await accounts.getUserByEmail(ADMIN))!;
    expect(user.email_verified_at).toBeNull();
    expect(await access.isPlatformAdminUser(user)).toBe(false);
    // Signing in again still doesn't, even with Google vouching for the email.
    expect(await svc.resolveGoogleSignIn(claims("sub-admin", ADMIN), "/admin", "customer", ORIGIN)).toMatchObject({ kind: "notice", code: "admin_confirm" });
    expect(await access.isPlatformAdminUser((await accounts.getUserByEmail(ADMIN))!)).toBe(false);
  });

  it("after the emailed confirmation, Google opens an admin-only session with no company", async () => {
    await accounts.consumeEmailVerification(await confirmLink(ADMIN));
    const user = (await accounts.getUserByEmail(ADMIN))!;
    const before = await counts();
    expect(await svc.resolveGoogleSignIn(claims("sub-admin", ADMIN), "/admin/users", "admin", ORIGIN)).toEqual({ kind: "session", userId: user.id, orgId: null, redirect: "/admin/users" });
    expect(await svc.resolveGoogleSignIn(claims("sub-admin", ADMIN), "/dashboard", "customer", ORIGIN)).toEqual({ kind: "session", userId: user.id, orgId: null, redirect: "/admin" });
    expect(await counts()).toEqual(before);
  });

  it("a revoked grant ends access: no session, no business", async () => {
    await access.revokePlatformAdmin(ADMIN, actor);
    const before = await counts();
    expect(await svc.resolveGoogleSignIn(claims("sub-admin", ADMIN), "/admin", "admin", ORIGIN)).toMatchObject({ kind: "notice", code: "no_admin_access" });
    expect(await svc.resolveGoogleSignIn(claims("sub-admin", ADMIN), "/dashboard", "customer", ORIGIN)).toMatchObject({ kind: "notice", code: "no_company" });
    expect(await access.isPlatformAdminUser((await accounts.getUserByEmail(ADMIN))!)).toBe(false);
    expect(await counts()).toEqual(before);
  });

  it("a customer can't use the admin sign-in, and a verified Google customer isn't an admin", async () => {
    const { done } = await newCustomer("sub-cust", "cust@gmail.test");
    expect(await svc.resolveGoogleSignIn(claims("sub-cust", "cust@gmail.test"), "/admin", "admin", ORIGIN)).toMatchObject({ kind: "notice", code: "no_admin_access" });
    expect(await svc.resolveGoogleSignIn(claims("sub-stranger", "stranger@gmail.test"), "/admin", "admin", ORIGIN)).toMatchObject({ kind: "notice", code: "no_admin_access" });
    expect(await access.isPlatformAdminUser((await repo.getRow("users", (done as { userId: string }).userId))!)).toBe(false);
  });

  it("a grant made later still needs a delivered link for a Google-only customer, and the dashboard says so", async () => {
    const { done } = await newCustomer("sub-later", "later@gmail.test");
    const result = await access.grantPlatformAdmin("later@gmail.test", actor, ORIGIN);
    expect(result.status).toBe("pending");
    const userId = (done as { userId: string }).userId;
    expect(await access.isPlatformAdminUser((await repo.getRow("users", userId))!)).toBe(false);
    const listed = (await access.listPlatformAdmins()).find((a) => a.email === "later@gmail.test")!;
    expect(listed).toMatchObject({ status: "pending", pendingReason: expect.stringContaining("still needs the emailed confirmation link") });
    // Only the delivered link turns it on.
    const mail = (await repo.selectRows("email_outbox", { match: { to: "later@gmail.test" } })).filter((m) => m.link.includes("/admin/verify")).at(-1)!;
    await accounts.consumeEmailVerification(new URL(mail.link).searchParams.get("token")!);
    expect(await access.isPlatformAdminUser((await repo.getRow("users", userId))!)).toBe(true);
  });

  it("the users list keeps Google-verified and emailed confirmation apart", async () => {
    const { userRows } = await import("@/lib/admin/model");
    const base = { name: "U", password_hash: null, is_platform_admin: false, created_at: "2026-01-01T00:00:00Z", last_login_at: null };
    const scope = {
      users: [
        { ...base, id: "google-only", email: "g@x.test", email_verified_at: null },
        { ...base, id: "emailed", email: "e@x.test", email_verified_at: "2026-01-02T00:00:00Z" },
        { ...base, id: "neither", email: "n@x.test", email_verified_at: null },
      ],
      orgs: [],
      memberships: [],
      googleUserIds: ["google-only"],
    } as unknown as Parameters<typeof userRows>[0];
    const rows = Object.fromEntries(userRows(scope).map((r) => [r.id, r]));
    expect(rows["google-only"]).toMatchObject({ googleSignIn: true, emailVerified: false });
    expect(rows.emailed).toMatchObject({ googleSignIn: false, emailVerified: true });
    expect(rows.neither).toMatchObject({ googleSignIn: false, emailVerified: false });
  });
});

describe("invited teammates", () => {
  it("join the inviting company with no business of their own, when the address matches", async () => {
    const { user, company } = await accounts.signUp({ company: "Inviting Co", name: "Owner", email: "owner@inviting.test", password: "owner-password-1" });
    const ctx = { workspaceId: company.id, userId: user.id, role: "owner" as const, name: "Owner" };
    await accounts.createInvite(ctx, company, { email: "teammate@gmail.test", role: "pricer" }, ORIGIN);
    const [mail] = await repo.selectRows("email_outbox", { match: { to: "teammate@gmail.test" } });
    const next = new URL(mail.link).pathname;
    const before = await counts();
    const out = await svc.resolveGoogleSignIn(claims("sub-invited", "teammate@gmail.test"), next, "customer", ORIGIN);
    expect(out).toMatchObject({ kind: "session", orgId: company.id, redirect: "/dashboard" });
    expect((await counts()).companies).toBe(before.companies);
  });

  it("a different Google address doesn't take the invite", async () => {
    const { user, company } = await accounts.signUp({ company: "Inviting Two", name: "Owner", email: "owner2@inviting.test", password: "owner-password-1" });
    await accounts.createInvite({ workspaceId: company.id, userId: user.id, role: "owner", name: "Owner" }, company, { email: "right@gmail.test", role: "pricer" }, ORIGIN);
    const [mail] = await repo.selectRows("email_outbox", { match: { to: "right@gmail.test" } });
    expect(await svc.resolveGoogleSignIn(claims("sub-wrong", "wrong@gmail.test"), new URL(mail.link).pathname, "customer", ORIGIN)).toMatchObject({ kind: "pending", redirect: "/signup/google" });
  });
});

describe("routes", () => {
  afterEach(() => {
    vi.doUnmock("next/headers");
    vi.unstubAllEnvs();
    vi.resetModules();
  });
  const mockCookies = (values: Record<string, string> = {}) => {
    const jar = { get: (k: string) => (values[k] ? { value: values[k] } : undefined), set: vi.fn(), delete: vi.fn() };
    vi.doMock("next/headers", () => ({ cookies: async () => jar }));
    return jar;
  };

  it("explains missing configuration and starts nothing", async () => {
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "");
    vi.resetModules();
    const jar = mockCookies();
    const { GET } = await import("@/app/api/auth/google/start/route");
    const res = await GET(new Request(`${ORIGIN}/api/auth/google/start?from=signup&next=/projects/new`));
    expect(res.headers.get("location")).toBe(`${ORIGIN}/signup?google=unavailable&next=%2Fprojects%2Fnew`);
    expect(jar.set).not.toHaveBeenCalled();
  });

  it("the button is hidden unless both credentials are set", async () => {
    vi.doMock("next/font/google", () => ({ Google_Sans: () => ({ className: "font" }) }));
    const render = async (id: string, secret: string) => {
      vi.stubEnv("GOOGLE_CLIENT_ID", id);
      vi.stubEnv("GOOGLE_CLIENT_SECRET", secret);
      vi.resetModules();
      const { GoogleButton } = await import("@/components/auth/google-button");
      return GoogleButton({ next: "/dashboard", from: "signin" });
    };
    expect(await render("", "")).toBeNull();
    expect(await render("an-id", "")).toBeNull();
    expect(await render("", "a-value")).toBeNull();
    expect(await render("an-id", "a-value")).not.toBeNull();
    vi.doUnmock("next/font/google");
  });

  it("the emailed-link request makes the cookie last as long as the waiting sign-in", async () => {
    vi.resetModules();
    const freshAccounts = await import("@/lib/services/accounts");
    const freshSvc = await import("@/lib/services/google-accounts");
    await freshAccounts.signUp({ company: "Cookie Co", name: "C", email: "cookie@firm.test", password: "cookie-password-1" });
    const out = await freshSvc.resolveGoogleSignIn(claims("sub-cookie", "cookie@firm.test"), "/dashboard", "customer", ORIGIN);
    if (out.kind !== "pending") throw new Error("expected pending");
    const jar = mockCookies({ ea_google_pending: out.token });
    const { POST } = await import("@/app/api/auth/google/link/email/route");
    expect((await POST(new Request(`${ORIGIN}/api/auth/google/link/email`, { method: "POST" }))).status).toBe(200);
    const freshRepo = await (await import("@/lib/db")).getRepo();
    const [row] = await freshRepo.selectRows("pending_identities", { match: { subject: "sub-cookie" } });
    expect(jar.set.mock.calls[0][0]).toBe("ea_google_pending");
    expect(jar.set.mock.calls[0][2].expires.toISOString()).toBe(row.expires_at);
  });

  it("start keeps a safe destination and drops an unsafe one", async () => {
    vi.resetModules();
    const jar = mockCookies();
    const { GET } = await import("@/app/api/auth/google/start/route");
    const { decodeFlow } = await import("@/lib/auth/google");
    await GET(new Request(`${ORIGIN}/api/auth/google/start?next=${encodeURIComponent("//evil.test")}`));
    expect(decodeFlow(jar.set.mock.calls[0][1])?.next).toBe("/dashboard");
    await GET(new Request(`${ORIGIN}/api/auth/google/start?next=${encodeURIComponent("/sales/abc")}`));
    const flowCookie = jar.set.mock.calls[1];
    expect(decodeFlow(flowCookie[1])?.next).toBe("/sales/abc");
    expect(flowCookie[2]).toMatchObject({ httpOnly: true, sameSite: "lax" });
  });

  it("callback reports a cancel, a provider error and a missing browser state", async () => {
    vi.resetModules();
    mockCookies();
    const { GET } = await import("@/app/api/auth/google/callback/route");
    const at = async (q: string) => new URL((await GET(new Request(`${ORIGIN}/api/auth/google/callback?${q}`))).headers.get("location")!).searchParams.get("google");
    expect(await at("error=access_denied")).toBe("canceled");
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await at("error=server_error")).toBe("provider_error");
    quiet.mockRestore();
    expect(await at("code=abc&state=def")).toBe("expired");
  });
});
