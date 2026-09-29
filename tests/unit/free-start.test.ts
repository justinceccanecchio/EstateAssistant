/**
 * The free start: every real company gets 25 successfully analyzed items,
 * once. Photos, repeats, failures and deletions don't change the count; the
 * server enforces it for single, bulk and simultaneous requests; upgrading
 * lets work continue; the sample company is unaffected.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "ea-free-"));
process.env.DATA_DIR = dataDir;
process.env.AI_PROVIDER = "mock";
// These tests cover plan rules, which are kept for later but switched off in this release.
process.env.BILLING_ENABLED = "true";
process.env.DEMO_SEED = "false";
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

const photo = readFileSync(path.join(__dirname, "..", "fixtures", "lamp-full.jpg"));
type Ctx = import("@/lib/auth/context").RequestContext;

let repo: import("@/lib/db/repository").Repository;
let svc: typeof import("@/lib/services/items");
let photos: typeof import("@/lib/services/photos");
let queue: typeof import("@/lib/services/queue");
let bulk: typeof import("@/lib/services/bulk");
let accounts: typeof import("@/lib/services/accounts");
let ent: typeof import("@/lib/billing/entitlements");
let seq = 0;

beforeAll(async () => {
  repo = await (await import("@/lib/db")).getRepo();
  svc = await import("@/lib/services/items");
  photos = await import("@/lib/services/photos");
  queue = await import("@/lib/services/queue");
  bulk = await import("@/lib/services/bulk");
  accounts = await import("@/lib/services/accounts");
  ent = await import("@/lib/billing/entitlements");
});

async function newCompany(name: string) {
  const { user, company } = await accounts.signUp({ company: name, name: "Owner", email: `${name.replace(/\W/g, "").toLowerCase()}@free.test`, password: "a-long-password" });
  const ctx: Ctx = { workspaceId: company.id, userId: user.id, role: "owner" };
  const sale = await repo.createSale({ workspace_id: company.id, name: "Sale", address: null, city: null, state: null, zip: null, start_date: null, end_date: null, notes: null });
  return { ctx, company, saleId: sale.id };
}

async function itemWithPhotos(ctx: Ctx, saleId: string, n = 1) {
  const { item } = await svc.createItem(ctx, saleId, { client_request_id: `free-${++seq}`, quick_label: "lamp" });
  for (let i = 0; i < n; i++) await photos.savePhoto(item, { buffer: photo, type: "image/jpeg", name: `p${i}.jpg` });
  return item;
}

async function analyzeNow(ctx: Ctx, itemId: string) {
  const { jobId, alreadyRunning } = await svc.queueAnalysis(ctx, itemId);
  if (jobId && !alreadyRunning) await queue.runJobNow(jobId);
}

describe("25 free items", () => {
  it("a new company gets exactly 25; the 25th succeeds and the 26th needs a plan; upgrading continues", async () => {
    const { ctx, company, saleId } = await newCompany("Free One");
    expect(company.plan).toBe("trial");
    expect(company.trial_ends_at).toBeNull();
    const items = [];
    for (let i = 0; i < 25; i++) {
      const item = await itemWithPhotos(ctx, saleId, i === 0 ? 3 : 1); // several photos of one item = one item
      await analyzeNow(ctx, item.id);
      items.push(item);
    }
    expect((await repo.getItem(items[24].id))!.ai_status).toBe("succeeded");
    expect((await ent.freeItemUsage(company.id)).used).toBe(25);

    const item26 = await itemWithPhotos(ctx, saleId);
    await expect(svc.queueAnalysis(ctx, item26.id)).rejects.toThrow("You’ve used your 25 free items. Choose a plan to continue.");
    await expect(svc.queueAnalysis({ ...ctx, role: "pricer" }, item26.id)).rejects.toThrow(/Ask your company owner to choose a plan/);
    expect((await repo.getItem(item26.id))!.status).toBe("draft"); // nothing half-started

    // Re-analyzing an item that already counted doesn't use a new free item.
    await svc.reopenItem(ctx, items[0].id).catch(() => undefined);
    await analyzeNow(ctx, items[0].id);
    expect((await ent.freeItemUsage(company.id)).used).toBe(25);

    // Deleting items never gives free items back.
    await svc.deleteItem(ctx, items[1].id);
    expect((await ent.freeItemUsage(company.id)).used).toBe(25);
    await expect(svc.queueAnalysis(ctx, item26.id)).rejects.toThrow(/25 free items/);

    // Existing items stay editable after the allowance is used.
    await expect(svc.updateItemFields(ctx, items[2].id, { draft_price: 12 })).resolves.toBeTruthy();

    // Choosing a plan lets work continue (no automatic charge was ever enabled).
    expect((await repo.getWorkspace(company.id))!.overage_allowed).toBe(false);
    await repo.updateWorkspace(company.id, { plan: "professional", subscription_status: "active", current_period_start: new Date().toISOString(), current_period_end: new Date(Date.now() + 30 * 86400000).toISOString() });
    await analyzeNow(ctx, item26.id);
    expect((await repo.getItem(item26.id))!.ai_status).toBe("succeeded");
  }, 60_000);

  it("failed analyses don't use free items", async () => {
    const { ctx, company, saleId } = await newCompany("Free Fail");
    await repo.updateWorkspaceSettings(company.id, { simulate_ai_failures: 2 });
    const item = await itemWithPhotos(ctx, saleId);
    await analyzeNow(ctx, item.id);
    expect((await repo.getItem(item.id))!.status).toBe("error");
    expect((await ent.freeItemUsage(company.id)).used).toBe(0);
  });

  it("simultaneous and bulk requests can't go past 25", async () => {
    const { ctx, company, saleId } = await newCompany("Free Rush");
    // 23 used already.
    for (let i = 0; i < 23; i++) await analyzeNow(ctx, (await itemWithPhotos(ctx, saleId)).id);
    // Five requests at once for new items, and the same item requested twice: only 2 may be queued.
    const extra = await Promise.all(Array.from({ length: 5 }, () => itemWithPhotos(ctx, saleId)));
    const results = await Promise.allSettled([...extra.map((i) => svc.queueAnalysis(ctx, i.id)), svc.queueAnalysis(ctx, extra[0].id)]);
    const queuedItems = new Set(results.flatMap((r, n) => (r.status === "fulfilled" ? [n === 5 ? extra[0].id : extra[n].id] : [])));
    expect(queuedItems.size).toBe(2);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(3);

    // Bulk: nothing left to hand out, so the whole request is refused with the clear message.
    const more = await Promise.all(Array.from({ length: 3 }, () => itemWithPhotos(ctx, saleId)));
    await expect(bulk.runBulkAction(ctx, saleId, { ids: more.map((i) => i.id) }, { action: "analyze" })).rejects.toThrow(/25 free items/);

    // Even if more jobs slipped into the queue, the check right before running stops them.
    await queue.drainQueue({ deadlineMs: 20_000 });
    expect((await ent.freeItemUsage(company.id)).used).toBe(25);
  }, 60_000);

  it("bulk fills only what's left", async () => {
    const { ctx, company, saleId } = await newCompany("Free Bulk");
    for (let i = 0; i < 22; i++) await analyzeNow(ctx, (await itemWithPhotos(ctx, saleId)).id);
    const five = await Promise.all(Array.from({ length: 5 }, () => itemWithPhotos(ctx, saleId)));
    const r = await bulk.runBulkAction(ctx, saleId, { ids: five.map((i) => i.id) }, { action: "analyze" });
    expect(r.affected).toBe(3);
    expect(r.skipped.filter((s) => /25 free items/.test(s.reason))).toHaveLength(2);
    await queue.drainQueue({ deadlineMs: 20_000 });
    expect((await ent.freeItemUsage(company.id)).used).toBe(25);
  }, 60_000);

  it("the sample company never uses or affects real allowances", async () => {
    const demo = await repo.createWorkspace({ name: "Sample Co", is_demo: true, plan: "trial", subscription_status: "trialing" });
    await expect(ent.assertCanAnalyze(demo, 500)).resolves.toBeUndefined();
    const real = await newCompany("Free Separate");
    expect((await ent.freeItemUsage(real.company.id)).used).toBe(0);
  });
});
