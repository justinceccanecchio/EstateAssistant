/**
 * Platform-admin access: approved email + confirmed address, checked each
 * time; grants for existing and future accounts; revocation; and dashboard
 * numbers built only from real records.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { analysisStats, overview, paginate, realScope, revenueStatusMessage, userRows, type AdminInput } from "@/lib/admin/model";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "ea-admin-"));
process.env.DATA_DIR = dataDir;
process.env.AI_PROVIDER = "mock";
process.env.DEMO_SEED = "false";
process.env.EMAIL_TRANSPORT = "outbox"; // local test transport: messages are stored, counted as delivered
process.env.PLATFORM_ADMIN_EMAILS = "approved-one@admins.test, approved-two@admins.test";
delete process.env.RESEND_API_KEY;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

let repo: import("@/lib/db/repository").Repository;
let access: typeof import("@/lib/admin/access");
let accounts: typeof import("@/lib/services/accounts");

beforeAll(async () => {
  repo = await (await import("@/lib/db")).getRepo();
  access = await import("@/lib/admin/access");
  accounts = await import("@/lib/services/accounts");
});

const signUp = (email: string) => accounts.signUp({ company: `Co ${email}`, name: "Person", email, password: "a-long-password" });
async function confirmViaEmail(email: string) {
  const [latest] = (await repo.selectRows("email_outbox", { match: { to: email } })).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  const token = new URL(latest.link).searchParams.get("token")!;
  return accounts.consumeEmailVerification(token, { currentPassword: "a-long-password" });
}
const fresh = async (id: string) => (await repo.getRow("users", id))!;

describe("platform-admin access", () => {
  it("an approved email is NOT an admin until the address is confirmed by email", async () => {
    const { user } = await signUp("approved-one@admins.test");
    expect(await access.isPlatformAdminUser(user)).toBe(false);
    expect(await access.isApprovedAdminEmail(user.email)).toBe(true);
    await accounts.sendVerificationEmail(user, "http://localhost:3000", "admin");
    await confirmViaEmail(user.email);
    expect(await access.isPlatformAdminUser(await fresh(user.id))).toBe(true);
    const [grant] = await repo.selectRows("platform_admins", { match: { email: user.email } });
    expect(grant.status).toBe("active");
  });

  it("a link that wasn't actually emailed can't confirm an address", async () => {
    const { user } = await signUp("approved-two@admins.test");
    const { hashToken, newToken } = await import("@/lib/auth/crypto");
    const token = newToken();
    await repo.insertRow("login_tokens", { user_id: user.id, token_hash: hashToken(token), expires_at: new Date(Date.now() + 3600_000).toISOString(), used_at: null, purpose: "verify_email", email_delivered: false });
    await expect(accounts.consumeEmailVerification(token)).rejects.toThrow(/can't confirm/);
    expect(await access.isPlatformAdminUser(await fresh(user.id))).toBe(false);
  });

  it("existing verified accounts get access without being recreated; unverified ones stay pending", async () => {
    const actor = { userId: null, email: "tester" };
    const verified = await signUp("existing@customers.test");
    await accounts.sendVerificationEmail(verified.user, "http://x");
    await confirmViaEmail(verified.user.email);
    expect(await access.isPlatformAdminUser(await fresh(verified.user.id))).toBe(false);
    expect((await access.grantPlatformAdmin("Existing@Customers.test", actor, "http://x")).status).toBe("active");
    expect(await access.isPlatformAdminUser(await fresh(verified.user.id))).toBe(true);

    const unverified = await signUp("later@customers.test");
    const g = await access.grantPlatformAdmin("later@customers.test", actor, "http://x");
    expect(g.status).toBe("pending");
    expect(g.emailed).toBe(true);
    expect(await access.isPlatformAdminUser(await fresh(unverified.user.id))).toBe(false);
    await confirmViaEmail("later@customers.test");
    expect(await access.isPlatformAdminUser(await fresh(unverified.user.id))).toBe(true);

    // Granting an address with no account yet: pending, with an invitation to sign up.
    expect((await access.grantPlatformAdmin("future@customers.test", actor, "http://x")).status).toBe("pending");
    expect((await repo.selectRows("email_outbox", { match: { to: "future@customers.test" } }))[0].link).toContain("/signup?next=%2Fadmin");

    const log = await repo.selectRows("admin_audit", { match: { action: "grant_admin" } });
    expect(log.map((e) => e.target_id).sort()).toEqual(["existing@customers.test", "future@customers.test", "later@customers.test"]);
  });

  it("revoking works at once, including for PLATFORM_ADMIN_EMAILS addresses", async () => {
    const actor = { userId: null, email: "tester" };
    const [one] = await repo.selectRows("users", { match: { email: "approved-one@admins.test" } });
    expect(await access.isPlatformAdminUser(one)).toBe(true);
    await access.revokePlatformAdmin("approved-one@admins.test", actor);
    expect(await access.isPlatformAdminUser(one)).toBe(false); // same user record, next check
    await expect(access.revokePlatformAdmin("me@x.test", { userId: "x", email: "me@x.test" })).rejects.toThrow(/own access/);
    expect((await repo.selectRows("admin_audit", { match: { action: "revoke_admin" } })).map((e) => e.target_id)).toContain("approved-one@admins.test");
  });

  it("customer roles and the legacy flag never grant platform access", async () => {
    const { user } = await signUp("owner@customers.test");
    await accounts.sendVerificationEmail(user, "http://x");
    await confirmViaEmail(user.email);
    const legacy = await repo.updateRow("users", user.id, { is_platform_admin: true });
    expect(await access.isPlatformAdminUser(legacy)).toBe(false); // company owner + legacy flag: still no
  });
});

describe("dashboard numbers use real records only", () => {
  const t = "2026-09-01T10:00:00.000Z";
  const ws = (id: string, is_demo = false) => ({ id, name: id, is_demo, created_at: t }) as never;
  const input: AdminInput = {
    workspaces: [ws("real"), ws("demo", true)],
    users: [
      { id: "u1", email: "a@r.test", name: "A", created_at: t, last_login_at: new Date().toISOString(), email_verified_at: t } as never,
      { id: "u2", email: "b@r.test", name: "B", created_at: t, last_login_at: "2026-01-01T00:00:00.000Z" } as never,
      { id: "u3", email: "sample@heritage.test", name: "Sample", created_at: t, last_login_at: new Date().toISOString() } as never,
    ],
    memberships: [
      { id: "m1", org_id: "real", user_id: "u1", role: "owner", created_at: t } as never,
      { id: "m2", org_id: "real", user_id: "u2", role: "staff", created_at: t } as never,
      { id: "m3", org_id: "demo", user_id: "u3", role: "owner", created_at: t } as never,
    ],
    sales: [
      { id: "s1", workspace_id: "real", name: "Real project", is_demo: false, status: "active", created_at: t, updated_at: t } as never,
      { id: "s2", workspace_id: "real", name: "Old sample", is_demo: true, status: "active", created_at: t, updated_at: t } as never,
      { id: "s3", workspace_id: "demo", name: "Demo project", is_demo: true, status: "active", created_at: t, updated_at: t } as never,
    ],
    items: [
      { id: "i1", sale_id: "s1", workspace_id: "real", is_demo: false, status: "approved", ai_status: "succeeded", item_number: 1 } as never,
      { id: "i2", sale_id: "s1", workspace_id: "real", is_demo: false, status: "error", ai_status: "failed", item_number: 2 } as never,
      { id: "i3", sale_id: "s2", workspace_id: "real", is_demo: true, status: "approved", item_number: 1 } as never,
      { id: "i4", sale_id: "s3", workspace_id: "demo", is_demo: true, status: "approved", item_number: 1 } as never,
    ],
    analysisRuns: [
      { id: "r1", item_id: "i1", operation: "item_analysis", provider: "anthropic", status: "succeeded", estimated_cost_usd: 0.08, started_at: t, completed_at: t, error_code: null } as never,
      { id: "r2", item_id: "i1", operation: "item_analysis", provider: "anthropic", status: "succeeded", estimated_cost_usd: 0.07, started_at: t, completed_at: t, error_code: null } as never,
      { id: "r3", item_id: "i2", operation: "item_analysis", provider: "anthropic", status: "failed", estimated_cost_usd: null, started_at: t, completed_at: t, error_code: "timeout" } as never,
      { id: "r4", item_id: "i2", operation: "item_analysis", provider: "mock", status: "succeeded", estimated_cost_usd: null, started_at: t, completed_at: t, error_code: null } as never,
      { id: "r5", item_id: "i4", operation: "item_analysis", provider: "anthropic", status: "succeeded", estimated_cost_usd: 5, started_at: t, completed_at: t, error_code: null } as never,
    ],
    pricingRuns: [{ id: "p1", item_id: "i1", provider: "anthropic", status: "succeeded", estimated_cost_usd: 0.02, created_at: t } as never],
    jobs: [{ id: "j1", item_id: "i2", status: "queued" } as never, { id: "j2", item_id: "i4", status: "queued" } as never],
    itemSales: [],
    activity: [{ id: "a1", workspace_id: "demo", sale_id: "s3", message: "demo", created_at: t } as never, { id: "a2", workspace_id: "real", sale_id: "s1", message: "real", created_at: t } as never],
  };

  it("excludes demo companies, sample users, sample projects and mock analyses", () => {
    const scope = realScope(input);
    const o = overview(scope);
    expect(o).toMatchObject({ businesses: 1, registeredUsers: 2, activeUsers: 1, projects: 1, items: 2 });
    expect(o.ai).toMatchObject({ analyzedItems: 1, succeededRuns: 2, failedRuns: 1, pending: 1, estimatedCostUsd: 0.17, runsWithoutCost: 1 });
    expect(o.ai.reasons).toEqual([{ reason: "AI service took too long", count: 1 }]);
    expect(o.recentActivity.map((a) => a.id)).toEqual(["a2"]);
  });

  it("labels active users by recorded sign-ins only", () => {
    const rows = userRows(realScope(input));
    expect(rows.map((u) => [u.email, u.active])).toEqual(expect.arrayContaining([["a@r.test", true], ["b@r.test", false]]));
    expect(rows.find((u) => u.email === "b@r.test")!.lastLoginAt).toBe("2026-01-01T00:00:00.000Z");
  });

  it("filters AI usage by business and date, and paginates", () => {
    const scope = realScope(input);
    expect(analysisStats(scope, { from: "2026-10-01" }).succeededRuns).toBe(0);
    expect(analysisStats(scope, { org: "real", orgOf: (id) => scope.itemToOrg.get(id) }).estimatedCostUsd).toBe(0.17);
    const p = paginate(Array.from({ length: 60 }, (_, i) => i), 3);
    expect(p).toMatchObject({ page: 3, pages: 3, total: 60 });
    expect(p.rows).toEqual(Array.from({ length: 10 }, (_, i) => 50 + i));
    expect(paginate([], 5)).toMatchObject({ page: 1, pages: 1, total: 0 });
  });
});

describe("platform revenue note", () => {
  it("states the actual payment setting and never a revenue figure", () => {
    expect(revenueStatusMessage(true)).toBe("Payments are enabled. Revenue reporting is not yet available here. View payments and invoices in Stripe.");
    expect(revenueStatusMessage(false)).toBe("Payments are currently disabled. Revenue reporting is not yet available here.");
    for (const message of [revenueStatusMessage(true), revenueStatusMessage(false)]) expect(message).not.toMatch(/\$|\d/);
  });
});
