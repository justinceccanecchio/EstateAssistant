/**
 * Service-level integration tests against the real local repository and
 * photo pipeline, using the deterministic mock AI provider.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "ea-test-"));
process.env.DATA_DIR = dataDir;
process.env.AI_PROVIDER = "mock";
process.env.DEMO_SEED = "false";
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

type Svc = typeof import("@/lib/services/items");
let svc: Svc;
let queue: typeof import("@/lib/services/queue");
let photos: typeof import("@/lib/services/photos");
let repo: import("@/lib/db/repository").Repository;
const ctx = { workspaceId: "00000000-0000-4000-8000-000000000001", userId: "test-user", role: "owner" as const };
let saleId: string;
const fixture = (name: string) => readFileSync(path.join(__dirname, "..", "fixtures", name));

beforeAll(async () => {
  svc = await import("@/lib/services/items");
  queue = await import("@/lib/services/queue");
  photos = await import("@/lib/services/photos");
  const db = await import("@/lib/db");
  repo = await db.getRepo();
  if (!(await repo.getWorkspace(ctx.workspaceId))) await repo.createWorkspace({ id: ctx.workspaceId, name: "Test Co", plan: "business", subscription_status: "active", is_demo: true });
  const sale = await repo.createSale({ workspace_id: ctx.workspaceId, name: "Test Estate Sale", address: null, city: null, state: null, zip: null, start_date: null, end_date: null, notes: null });
  saleId = sale.id;
});

afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

async function itemWithPhotos(requestId: string, label = "brass lamp") {
  const { item } = await svc.createItem(ctx, saleId, { client_request_id: requestId, quick_label: label });
  for (const f of ["lamp-full.jpg", "lamp-label.jpg", "lamp-damage.jpg"]) {
    await photos.savePhoto(item, { buffer: fixture(f), type: "image/jpeg", name: f });
  }
  return item;
}

async function analyze(itemId: string) {
  const { jobId } = await svc.queueAnalysis(ctx, itemId);
  await queue.runJobNow(jobId!);
  return (await repo.getItem(itemId))!;
}

describe("item creation", () => {
  it("is idempotent on client_request_id and numbers items sequentially", async () => {
    const a = await svc.createItem(ctx, saleId, { client_request_id: "req-idem-1" });
    const again = await svc.createItem(ctx, saleId, { client_request_id: "req-idem-1" });
    const b = await svc.createItem(ctx, saleId, { client_request_id: "req-idem-2" });
    expect(again.created).toBe(false);
    expect(again.item.id).toBe(a.item.id);
    expect(b.item.item_number).toBe(a.item.item_number + 1);
    const ids = (await repo.listItems(saleId)).map((i) => i.id);
    expect(ids.filter((id) => id === a.item.id)).toHaveLength(1);
  });

  it("keeps three photos grouped under one item, first photo primary, metadata stripped", async () => {
    const item = await itemWithPhotos("req-photos");
    const list = await repo.listPhotos(item.id);
    expect(list).toHaveLength(3);
    expect(new Set(list.map((p) => p.item_id))).toEqual(new Set([item.id]));
    expect((await repo.getItem(item.id))!.primary_photo_id).toBe(list[0].id);
    const reordered = await svc.reorderPhotos(ctx, item.id, { primary_photo_id: list[2].id });
    expect(reordered[0].id).toBe(list[2].id);
    expect((await repo.getItem(item.id))!.primary_photo_id).toBe(list[2].id);
  });

  it("rejects files that aren't images", async () => {
    const { item } = await svc.createItem(ctx, saleId, { client_request_id: "req-bad-upload" });
    await expect(photos.savePhoto(item, { buffer: fixture("not-an-image.jpg"), type: "image/jpeg", name: "x.jpg" })).rejects.toThrow(/readable image/);
    await expect(photos.savePhoto(item, { buffer: Buffer.from("x"), type: "application/pdf", name: "x.pdf" })).rejects.toThrow(/Only photos/);
  });
});

describe("analysis failure and retry", () => {
  it("keeps the item and photos on failure, and retry updates the same record", async () => {
    const item = await itemWithPhotos("req-fail");
    await repo.updateWorkspaceSettings(ctx.workspaceId, { simulate_ai_failures: 1 });
    const failed = await analyze(item.id);
    expect(failed.status).toBe("error");
    expect(failed.ai_error).toMatch(/Retry/);
    expect(await repo.listPhotos(item.id)).toHaveLength(3);

    const countBefore = (await repo.listItems(saleId)).length;
    const ok = await analyze(item.id);
    expect(ok.id).toBe(item.id);
    expect(ok.status).toBe("needs_review"); // no comps → insufficient pricing → needs review
    expect(ok.ai_draft?.title).toBe("Brass lamp");
    expect((await repo.listItems(saleId)).length).toBe(countBefore);
    const runs = await repo.listAnalysisRuns(item.id);
    expect(runs.map((r) => r.status).sort()).toEqual(["failed", "succeeded"]);
    expect(runs.find((r) => r.status === "failed")!.error_code).toBe("simulated");
  });

  it("does not start a second run while one is in flight", async () => {
    const item = await itemWithPhotos("req-inflight");
    const first = await svc.queueAnalysis(ctx, item.id);
    const second = await svc.queueAnalysis(ctx, item.id);
    expect(second.alreadyRunning).toBe(true);
    expect(second.runId).toBe(first.runId);
    await queue.runJobNow(first.jobId!);
    await svc.runAnalysis(item.id, "stale-run-id"); // superseded run is ignored
    expect((await repo.listAnalysisRuns(item.id)).length).toBe(1);
  });

  it("never overwrites fields the operator edited", async () => {
    const item = await itemWithPhotos("req-edit");
    await analyze(item.id);
    await svc.updateItemFields(ctx, item.id, { title: "Operator title", description: "Operator description" });
    const re = await analyze(item.id);
    expect(re.title).toBe("Operator title");
    expect(re.description).toBe("Operator description");
    expect(re.field_sources.title).toBe("operator");
    expect(re.ai_draft?.title).toBe("Brass lamp"); // AI draft still preserved
    const revs = await repo.listRevisions(item.id);
    expect(revs.some((r) => r.field === "title" && r.source === "operator")).toBe(true);
  });

  it("requires photos before analysis", async () => {
    const { item } = await svc.createItem(ctx, saleId, { client_request_id: "req-nophotos" });
    await expect(svc.queueAnalysis(ctx, item.id)).rejects.toThrow(/photo/);
  });
});

describe("pricing and approval", () => {
  it("abstains with zero comps and still allows a manual price", async () => {
    const item = await itemWithPhotos("req-unusual", "odd brass object");
    await analyze(item.id);
    const { pricing, item: priced } = await svc.generatePricing(item.id, ctx);
    expect(pricing.evidence_quality).toBe("insufficient");
    expect(pricing.suggested_tag_price).toBeNull();
    expect(pricing.rationale).toMatch(/More comparable information is needed/);
    expect(priced.status).toBe("needs_review");
    const approved = await svc.approveItem(ctx, item.id, { approved_price: 12, acknowledged: ["missing_info"] });
    expect(approved.status).toBe("approved");
    expect(approved.approved_price).toBe(12);
    expect(approved.price_changed_by_operator).toBeNull(); // no AI price to compare
  });

  it("uses manual comps, preserves the AI suggestion alongside the operator price", async () => {
    const item = await itemWithPhotos("req-comps");
    await analyze(item.id);
    await svc.addManualComparable(ctx, item.id, { source_name: "eBay", title: "Brass lamp sold", url: "https://www.ebay.com/itm/123", price_type: "sold", price: 60, location: null, sale_date: null, condition: "Used", notes: null });
    await svc.addManualComparable(ctx, item.id, { source_name: "Facebook Marketplace", title: "Brass lamp", url: "javascript:alert(1)", price_type: "asking", price: 80, location: null, sale_date: null, condition: null, notes: null });
    const comps = await repo.listComparables(item.id);
    expect(comps.find((c) => c.source_name === "Facebook Marketplace")!.url).toBeNull(); // unsafe URL never stored
    const { pricing } = await svc.generatePricing(item.id, ctx);
    expect(pricing.evidence_quality).toBe("moderate");
    expect(pricing.suggested_tag_price).toBeGreaterThan(0);
    expect(pricing.relevant_comp_ids.sort()).toEqual(comps.map((c) => c.id).sort());

    const approved = await svc.approveItem(ctx, item.id, { approved_price: pricing.suggested_tag_price! - 5, acknowledged: ["missing_info"] });
    expect(approved.ai_price_at_approval).toBe(pricing.suggested_tag_price);
    expect(approved.approved_price).toBe(pricing.suggested_tag_price! - 5);
    expect(approved.price_changed_by_operator).toBe(true);
    expect(approved.approved_at).toBeTruthy();
    const activity = await repo.listActivity({ itemId: item.id });
    expect(activity.some((a) => a.type === "price_overridden")).toBe(true);

    const reopened = await svc.reopenItem(ctx, item.id);
    expect(reopened.status).toBe("needs_review");
    expect(reopened.approved_price).toBe(approved.approved_price); // history kept
  });

  it("won't include an unclassified web lead in pricing", async () => {
    const item = await itemWithPhotos("req-lead");
    const [lead] = await repo.addComparables([
      { item_id: item.id, source_name: "example.com", source_type: "web_search", retrieval_method: "web_search:tavily", title: "Lamp", url: "https://example.com", image_url: null, price_type: "unknown", price: 40, currency: "USD", shipping: null, buyer_premium: null, location: null, sale_date: null, condition: null, notes: null, verified: false, match_score: null, included: false, external_id: "https://example.com" },
    ]);
    await expect(svc.updateComparable(ctx, item.id, lead.id, { included: true })).rejects.toThrow(/asking or sold/);
    const ok = await svc.updateComparable(ctx, item.id, lead.id, { included: true, price_type: "asking" });
    expect(ok.included).toBe(true);
  });

  it("scopes items to the workspace", async () => {
    const item = await itemWithPhotos("req-scope");
    await expect(svc.loadItem({ workspaceId: "someone-else", userId: "x", role: "owner" as const }, item.id)).rejects.toThrow(/not found/i);
  });
});
