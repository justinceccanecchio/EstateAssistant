/**
 * Per-item pricing foundation: every real business gets its first 100
 * successfully analyzed items free, once, shared across its users and
 * projects. Allowance is reserved before processing and released on failure;
 * photos, re-analysis, retries and deletion never change the count; the
 * server enforces it for single, bulk and simultaneous requests; past 100 a
 * billing choice is required (payments aren't connected yet).
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "ea-allow-"));
process.env.DATA_DIR = dataDir;
process.env.AI_PROVIDER = "mock";
process.env.DEMO_SEED = "false";
// The allowance applies whether or not billing is switched on.
delete process.env.BILLING_ENABLED;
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
let ai: typeof import("@/lib/ai");
let seq = 0;

beforeAll(async () => {
  repo = await (await import("@/lib/db")).getRepo();
  svc = await import("@/lib/services/items");
  photos = await import("@/lib/services/photos");
  queue = await import("@/lib/services/queue");
  bulk = await import("@/lib/services/bulk");
  accounts = await import("@/lib/services/accounts");
  ent = await import("@/lib/billing/entitlements");
  ai = await import("@/lib/ai");
});

async function newCompany(name: string) {
  const { user, company } = await accounts.signUp({ company: name, name: "Owner", email: `${name.replace(/\W/g, "").toLowerCase()}@allow.test`, password: "a-long-password" });
  const ctx: Ctx = { workspaceId: company.id, userId: user.id, role: "owner" };
  return { ctx, company, saleId: await newSale(company.id) };
}

async function newSale(orgId: string) {
  return (await repo.createSale({ workspace_id: orgId, name: `Sale ${++seq}`, address: null, city: null, state: null, zip: null, start_date: null, end_date: null, notes: null })).id;
}

async function itemWithPhotos(ctx: Ctx, saleId: string, n = 1) {
  const { item } = await svc.createItem(ctx, saleId, { client_request_id: `allow-${++seq}`, quick_label: "lamp" });
  for (let i = 0; i < n; i++) await photos.savePhoto(item, { buffer: photo, type: "image/jpeg", name: `p${i}.jpg` });
  return item;
}

async function analyzeNow(ctx: Ctx, itemId: string) {
  const { jobId, alreadyRunning } = await svc.queueAnalysis(ctx, itemId);
  if (jobId && !alreadyRunning) return queue.runJobNow(jobId);
  return null;
}

/** Mark n made-up items as already counted, to reach the edge of the allowance quickly. */
async function preUse(orgId: string, n: number) {
  const at = new Date().toISOString();
  for (let i = 0; i < n; i++) {
    await repo.insertRow("item_usage", { org_id: orgId, item_id: crypto.randomUUID(), sale_id: null, status: "counted", charge: "free", reserved_at: at, counted_at: at, stripe_reported_at: null });
  }
}

const used = async (orgId: string) => (await ent.usageSummary((await repo.getWorkspace(orgId))!)).freeUsed;

describe("100 free items", () => {
  it("the 100th item succeeds, the 101st requires a billing choice, and existing work stays available", async () => {
    const { ctx, company, saleId } = await newCompany("Hundred Co");
    const items = [];
    for (let i = 0; i < 100; i++) {
      const item = await itemWithPhotos(ctx, saleId);
      expect(await analyzeNow(ctx, item.id)).toBe("succeeded");
      items.push(item);
    }
    expect((await repo.getItem(items[99].id))!.ai_status).toBe("succeeded");
    const summary = await ent.usageSummary(company);
    expect(summary).toMatchObject({ freeUsed: 100, freeRemaining: 0, freeInProgress: 0, needsChoice: true, coverage: null });

    const item101 = await itemWithPhotos(ctx, saleId);
    const err = await svc.queueAnalysis(ctx, item101.id).catch((e) => e);
    expect(err.status).toBe(402);
    expect(err.details).toMatchObject({ code: "billing_choice_required", used: 100, limit: 100 });
    expect(err.message).toMatch(/used your 100 free items.*pay-per-item \(\$0\.10 each\) or unlimited \(\$99\/month\)/);
    await expect(svc.queueAnalysis({ ...ctx, role: "pricer" }, item101.id)).rejects.toThrow(/Ask your company owner/);
    expect((await repo.getItem(item101.id))!.status).toBe("draft"); // nothing half-started
    expect(await used(company.id)).toBe(100);

    // Existing work stays available: editing, approving and re-analyzing a counted item (free).
    await expect(svc.updateItemFields(ctx, items[2].id, { draft_price: 12 })).resolves.toBeTruthy();
    expect(await analyzeNow(ctx, items[3].id)).toBe("succeeded");
    expect(await used(company.id)).toBe(100);
  }, 240_000);

  it("a paid choice (once billing is connected) lets the 101st item through and records how it's covered", async () => {
    const { ctx, company, saleId } = await newCompany("Paid Later");
    await preUse(company.id, 100);
    const a = await itemWithPhotos(ctx, saleId);
    await expect(svc.queueAnalysis(ctx, a.id)).rejects.toMatchObject({ status: 402 });
    await repo.updateWorkspace(company.id, { plan: "per_item", subscription_status: "active" });
    // While billing is off on a server, even an active paid subscription unlocks nothing there.
    await expect(svc.queueAnalysis(ctx, a.id)).rejects.toMatchObject({ status: 402 });
    process.env.BILLING_ENABLED = "true";
    expect(await analyzeNow(ctx, a.id)).toBe("succeeded");
    await repo.updateWorkspace(company.id, { plan: "unlimited", subscription_status: "active" });
    const b = await itemWithPhotos(ctx, saleId);
    expect(await analyzeNow(ctx, b.id)).toBe("succeeded");
    const rows = await repo.selectRows("item_usage", { match: { org_id: company.id } });
    expect(rows.find((r) => r.item_id === a.id)).toMatchObject({ status: "counted", charge: "per_item" });
    expect(rows.find((r) => r.item_id === b.id)).toMatchObject({ status: "counted", charge: "unlimited" });
    expect(await used(company.id)).toBe(100); // free items unchanged
    // A choice that isn't active (e.g. payment never completed) doesn't count.
    await repo.updateWorkspace(company.id, { plan: "unlimited", subscription_status: "incomplete" });
    const c = await itemWithPhotos(ctx, saleId);
    await expect(svc.queueAnalysis(ctx, c.id)).rejects.toMatchObject({ status: 402 });
    // A failed payment pauses new items with its own message; existing work stays editable.
    await repo.updateWorkspace(company.id, { plan: "unlimited", subscription_status: "past_due" });
    const failed = (await repo.getWorkspace(company.id))!;
    expect(ent.accessState(failed)).toMatchObject({ writable: true, message: expect.stringMatching(/payment didn't go through/) });
    await expect(svc.queueAnalysis(ctx, c.id)).rejects.toMatchObject({ status: 402, details: { code: "payment_failed" } });
    await expect(svc.updateItemFields(ctx, a.id, { draft_price: 9 })).resolves.toBeTruthy();
    delete process.env.BILLING_ENABLED;
  }, 60_000);
});

describe("what counts as an item", () => {
  it("several photos of one item count once", async () => {
    const { ctx, company, saleId } = await newCompany("Photo Co");
    const item = await itemWithPhotos(ctx, saleId, 5);
    expect(await analyzeNow(ctx, item.id)).toBe("succeeded");
    expect(await used(company.id)).toBe(1);
    const run = (await repo.listAnalysisRuns(item.id))[0];
    expect((run.input_summary as { photo_count: number }).photo_count).toBe(5);
  });

  it("a failed analysis uses nothing and gives its reservation back; a later success counts once", async () => {
    const { ctx, company, saleId } = await newCompany("Fail Co");
    await repo.updateWorkspaceSettings(company.id, { simulate_ai_failures: 1 });
    const item = await itemWithPhotos(ctx, saleId);
    const { jobId } = await svc.queueAnalysis(ctx, item.id);
    expect(await ent.usageSummary(company)).toMatchObject({ freeUsed: 1, freeInProgress: 1 }); // reserved before processing
    expect(await queue.runJobNow(jobId!)).toBe("failed");
    expect((await repo.getItem(item.id))!.status).toBe("error");
    expect(await used(company.id)).toBe(0);
    expect(await repo.selectRows("item_usage", { match: { org_id: company.id } })).toHaveLength(0);
    // Retrying the failed item, successfully this time, counts it once.
    expect(await analyzeNow(ctx, item.id)).toBe("succeeded");
    expect(await used(company.id)).toBe(1);
  });

  it("an automatic retry after a temporary AI problem keeps the reservation and counts once", async () => {
    const { ctx, company, saleId } = await newCompany("Retry Co");
    const item = await itemWithPhotos(ctx, saleId);
    const provider = ai.getAiProvider();
    const spy = vi.spyOn(provider, "analyzeItem").mockRejectedValueOnce(new ai.AiError("rate_limit"));
    const { jobId } = await svc.queueAnalysis(ctx, item.id);
    expect(await queue.runJobNow(jobId!)).toBe("queued"); // will retry
    expect(await ent.usageSummary(company)).toMatchObject({ freeUsed: 1, freeInProgress: 1 });
    expect(await queue.runJobNow(jobId!)).toBe("succeeded");
    spy.mockRestore();
    expect(await ent.usageSummary(company)).toMatchObject({ freeUsed: 1, freeInProgress: 0 });
    expect(await repo.selectRows("item_usage", { match: { org_id: company.id } })).toHaveLength(1);
  });

  it("re-analysis is free, and works even when the free items are used up", async () => {
    const { ctx, company, saleId } = await newCompany("Again Co");
    const item = await itemWithPhotos(ctx, saleId);
    expect(await analyzeNow(ctx, item.id)).toBe("succeeded");
    await preUse(company.id, 99);
    expect(await used(company.id)).toBe(100);
    for (let i = 0; i < 3; i++) expect(await analyzeNow(ctx, item.id)).toBe("succeeded");
    expect(await used(company.id)).toBe(100);
    expect(await repo.countRows("usage_events", { match: { org_id: company.id, item_id: item.id } })).toBe(4); // AI cost still tracked
  });

  it("deleting a counted item never gives it back; deleting an item still waiting releases its reservation", async () => {
    const { ctx, company, saleId } = await newCompany("Delete Co");
    const done = await itemWithPhotos(ctx, saleId);
    expect(await analyzeNow(ctx, done.id)).toBe("succeeded");
    await svc.deleteItem(ctx, done.id);
    expect(await used(company.id)).toBe(1);

    const waiting = await itemWithPhotos(ctx, saleId);
    await svc.queueAnalysis(ctx, waiting.id); // reserved, never run
    expect(await used(company.id)).toBe(2);
    await svc.deleteItem(ctx, waiting.id);
    expect(await used(company.id)).toBe(1);

    // Deleting a whole project: counted items stay counted.
    const sale2 = await newSale(company.id);
    const counted = await itemWithPhotos(ctx, sale2);
    expect(await analyzeNow(ctx, counted.id)).toBe("succeeded");
    const pending = await itemWithPhotos(ctx, sale2);
    await svc.queueAnalysis(ctx, pending.id);
    expect(await used(company.id)).toBe(3);
    await svc.deleteSale(ctx, sale2);
    expect(await used(company.id)).toBe(2);
  });
});

describe("simultaneous and bulk requests", () => {
  it("simultaneous single requests can't go past 100 or count an item twice", async () => {
    const { ctx, company, saleId } = await newCompany("Rush Co");
    await preUse(company.id, 98);
    const extra = await Promise.all(Array.from({ length: 6 }, () => itemWithPhotos(ctx, saleId)));
    // Six new items at once, plus the first item requested twice more: only 2 can be reserved.
    const results = await Promise.allSettled([...extra.map((i) => svc.queueAnalysis(ctx, i.id)), svc.queueAnalysis(ctx, extra[0].id), svc.queueAnalysis(ctx, extra[0].id)]);
    expect(results.filter((r) => r.status === "rejected").every((r) => (r as PromiseRejectedResult).reason.status === 402)).toBe(true);
    expect(await used(company.id)).toBe(100);
    const reserved = await repo.selectRows("item_usage", { match: { org_id: company.id, status: "reserved" } });
    expect(new Set(reserved.map((r) => r.item_id)).size).toBe(reserved.length); // never the same item twice
    expect(reserved).toHaveLength(2);
    await queue.drainQueue({ deadlineMs: 20_000 });
    expect(await ent.usageSummary(company)).toMatchObject({ freeUsed: 100, freeInProgress: 0 });
  }, 60_000);

  it("the reservation itself is atomic even without the in-process lock", async () => {
    const { company } = await newCompany("Atomic Co");
    await preUse(company.id, 97);
    const ids = Array.from({ length: 10 }, () => crypto.randomUUID());
    const staleBefore = new Date(Date.now() - 3_600_000).toISOString();
    const outcomes = await Promise.all(ids.map((id) => repo.reserveItemUsage(company.id, [{ itemId: id, saleId: null }], { freeLimit: 100, paidCharge: null, staleBefore })));
    const flat = outcomes.flatMap((o) => Object.values(o));
    expect(flat.filter((o) => o === "free")).toHaveLength(3);
    expect(flat.filter((o) => o === "blocked")).toHaveLength(7);
    // The same item in one request, or again later, is "existing".
    const again = await repo.reserveItemUsage(company.id, [{ itemId: ids[0], saleId: null }, { itemId: ids[0], saleId: null }], { freeLimit: 100, paidCharge: null, staleBefore });
    expect(Object.values(again)).toEqual([flat[0] === "free" ? "existing" : "blocked"]);
  });

  it("bulk analysis fills only what's left and reports the rest", async () => {
    const { ctx, company, saleId } = await newCompany("Bulk Co");
    await preUse(company.id, 97);
    const five = await Promise.all(Array.from({ length: 5 }, () => itemWithPhotos(ctx, saleId)));
    const r = await bulk.runBulkAction(ctx, saleId, { ids: five.map((i) => i.id) }, { action: "analyze" });
    expect(r.affected).toBe(3);
    expect(r.skipped.filter((s) => /used your 100 free items/.test(s.reason))).toHaveLength(2);
    await queue.drainQueue({ deadlineMs: 20_000 });
    expect(await ent.usageSummary(company)).toMatchObject({ freeUsed: 100, freeInProgress: 0 });
    // Nothing left: the whole request is refused with the billing choice.
    const more = await Promise.all(Array.from({ length: 2 }, () => itemWithPhotos(ctx, saleId)));
    await expect(bulk.runBulkAction(ctx, saleId, { ids: more.map((i) => i.id) }, { action: "analyze" })).rejects.toMatchObject({ status: 402, details: { code: "billing_choice_required" } });
  }, 60_000);

  it("a reservation left behind by work that ended without finishing is released later", async () => {
    const { company } = await newCompany("Stale Co");
    const old = new Date(Date.now() - 2 * ent.reservationStaleMs()).toISOString();
    await repo.insertRow("item_usage", { org_id: company.id, item_id: crypto.randomUUID(), sale_id: null, status: "reserved", charge: "free", reserved_at: old, counted_at: null, stripe_reported_at: null });
    expect(await used(company.id)).toBe(1);
    await ent.reserveAllowance(company, []);
    await repo.reserveItemUsage(company.id, [], { freeLimit: 100, paidCharge: null, staleBefore: new Date(Date.now() - ent.reservationStaleMs()).toISOString() });
    expect(await used(company.id)).toBe(0);
  });
});

describe("shared within a business, separate between businesses", () => {
  it("every user and project in a business draws on the same 100; other businesses are unaffected", async () => {
    const a = await newCompany("Shared A");
    const b = await newCompany("Shared B");
    const staff = await accounts.signUp({ company: "Ignored", name: "Staff", email: "staff@sharedA.test", password: "a-long-password" });
    await repo.insertRow("memberships", { org_id: a.company.id, user_id: staff.user.id, role: "pricer" });
    const staffCtx: Ctx = { workspaceId: a.company.id, userId: staff.user.id, role: "pricer" };
    const otherSale = await newSale(a.company.id);

    expect(await analyzeNow(a.ctx, (await itemWithPhotos(a.ctx, a.saleId)).id)).toBe("succeeded");
    expect(await analyzeNow(staffCtx, (await itemWithPhotos(staffCtx, otherSale)).id)).toBe("succeeded");
    expect(await used(a.company.id)).toBe(2);
    expect(await used(b.company.id)).toBe(0);

    await preUse(a.company.id, 98);
    await expect(svc.queueAnalysis(staffCtx, (await itemWithPhotos(staffCtx, otherSale)).id)).rejects.toMatchObject({ status: 402 });
    expect(await analyzeNow(b.ctx, (await itemWithPhotos(b.ctx, b.saleId)).id)).toBe("succeeded"); // B still has its own 100
    expect(await used(b.company.id)).toBe(1);
  }, 60_000);

  it("the sample company is never metered", async () => {
    const demo = await repo.createWorkspace({ name: "Sample Co", is_demo: true, plan: "trial", subscription_status: "trialing" });
    expect(await ent.reserveAllowance(demo, [{ id: "x", sale_id: "s" }])).toEqual({ x: "exempt" });
    expect(await ent.usageSummary(demo)).toMatchObject({ exempt: true, needsChoice: false });
    expect(await repo.selectRows("item_usage", { match: { org_id: demo.id } })).toHaveLength(0);
  });
});

describe("carrying over existing usage", () => {
  it("counts real analyzed items once, in order; excludes demo and test-analyzer runs; never resets or charges", async () => {
    const { backfillItemUsage } = await import("@/lib/db/item-usage-backfill");
    const ws = (id: string, is_demo = false) => ({ id, is_demo }) as import("@/lib/types").Workspace;
    const run = (item_id: string, provider: string, at: string, status = "succeeded") =>
      ({ item_id, operation: "item_analysis", status, provider, started_at: at, completed_at: at }) as import("@/lib/types").AnalysisRun;
    const items = Array.from({ length: 103 }, (_, n) => ({ id: `i${n}`, workspace_id: "real", sale_id: "s" }));
    const rows = backfillItemUsage({
      workspaces: [ws("real"), ws("demo", true)],
      items: [...items, { id: "mock1", workspace_id: "real", sale_id: "s" }, { id: "d1", workspace_id: "demo", sale_id: "s" }, { id: "f1", workspace_id: "real", sale_id: "s" }],
      ai_analysis_runs: [
        ...items.map((i, n) => run(i.id, "qwen", `2026-10-01T00:${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}Z`)),
        run("i0", "qwen", "2026-10-02T00:00:00Z"), // re-analysis: still one item
        run("mock1", "mock", "2026-10-01T00:00:00Z"),
        run("d1", "anthropic", "2026-10-01T00:00:00Z"),
        run("f1", "qwen", "2026-10-01T00:00:00Z", "failed"),
      ],
      usage_events: [{ org_id: "real", kind: "item_analysis", billable: true, item_id: "gone", sale_id: "s", created_at: "2026-09-30T00:00:00Z" }], // a deleted item still counts
      item_usage: [],
    });
    expect(rows).toHaveLength(104); // 103 items + the deleted one
    expect(rows.filter((r) => r.charge === "free")).toHaveLength(100);
    // The deleted item was first, so it takes one of the 100 free items and i99 is the first beyond them.
    expect(rows.filter((r) => r.charge === "legacy").map((r) => r.item_id)).toEqual(["i99", "i100", "i101", "i102"]);
    expect(rows[0].item_id).toBe("gone"); // first analyzed, first counted
    expect(rows.every((r) => r.status === "counted" && r.org_id === "real")).toBe(true);
    expect(rows.find((r) => ["mock1", "d1", "f1"].includes(r.item_id))).toBeUndefined();
  });
});
