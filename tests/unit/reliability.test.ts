/**
 * Regression tests for the UX & reliability pass: approval policy, approved
 * locking, pricing freshness, run claiming/superseding, stalled retry,
 * currency and evidence guardrails, partial sale updates, idempotent uploads.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { approvalChecks, missingAcknowledgements, parsePrice } from "@/lib/approval";
import { assessComparable, rulesRecommendation } from "@/lib/pricing/engine";
import { describePricingChanges, isPricingStale } from "@/lib/pricing/fingerprint";
import { definedOnly, UpdateSaleSchema, ComparableInputSchema } from "@/lib/schemas";
import { analysisTiming } from "@/lib/status";
import { makeComp, makeItem } from "./factories";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "ea-rel-"));
process.env.DATA_DIR = dataDir;
process.env.AI_PROVIDER = "mock";
process.env.DEMO_SEED = "false";
process.env.ANALYSIS_STALE_MS = "2000";
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

let svc: typeof import("@/lib/services/items");
let queue: typeof import("@/lib/services/queue");
let photos: typeof import("@/lib/services/photos");
let repo: import("@/lib/db/repository").Repository;
const ctx = { workspaceId: "00000000-0000-4000-8000-000000000001", userId: "test-user", role: "owner" as const };
let saleId: string;
const fixture = (name: string) => readFileSync(path.join(__dirname, "..", "fixtures", name));
let seq = 0;

beforeAll(async () => {
  svc = await import("@/lib/services/items");
  queue = await import("@/lib/services/queue");
  photos = await import("@/lib/services/photos");
  repo = await (await import("@/lib/db")).getRepo();
  if (!(await repo.getWorkspace(ctx.workspaceId))) await repo.createWorkspace({ id: ctx.workspaceId, name: "Test Co", plan: "business", subscription_status: "active", is_demo: true });
  saleId = (await repo.createSale({ workspace_id: ctx.workspaceId, name: "Reliability Sale", address: "1 Elm", city: "Town", state: null, zip: null, start_date: "2026-10-01", end_date: "2026-10-03", notes: "keep me" })).id;
});
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

async function analyzedItem(label = "brass lamp") {
  const { item } = await svc.createItem(ctx, saleId, { client_request_id: `rel-${++seq}`, quick_label: label });
  for (const f of ["lamp-full.jpg", "lamp-label.jpg"]) await photos.savePhoto(item, { buffer: fixture(f), type: "image/jpeg", name: f });
  const { jobId } = await svc.queueAnalysis(ctx, item.id);
  await queue.runJobNow(jobId!);
  return (await repo.getItem(item.id))!;
}
const sold = (itemId: string, price = 60) =>
  svc.addManualComparable(ctx, itemId, { source_name: "eBay", title: "Similar", url: null, price_type: "sold", price, location: null, sale_date: null, condition: null, notes: null });

describe("shared approval policy", () => {
  const base = makeItem({ missing_information: ["Check the base"], specialist_review: true, suggested_tag_price: 40 });
  it("requires acknowledgements for unresolved checks, specialist flags and outdated suggestions", () => {
    const checks = approvalChecks(base, { price: 40, pricingStale: true });
    expect(checks.filter((c) => c.kind === "ack").map((c) => c.id).sort()).toEqual(["missing_info", "outdated_price", "specialist"]);
    expect(missingAcknowledgements(checks, ["missing_info", "specialist"]).map((c) => c.id)).toEqual(["outdated_price"]);
  });
  it("labels operator-set prices honestly and blocks missing prices/titles", () => {
    expect(approvalChecks(makeItem({ suggested_tag_price: null }), { price: 25, pricingStale: false }).map((c) => c.id)).toContain("operator_price");
    expect(approvalChecks(makeItem({ suggested_tag_price: 40 }), { price: 40, pricingStale: false }).map((c) => c.id)).not.toContain("operator_price");
    expect(approvalChecks(makeItem({ title: null, quick_label: null }), { price: null, pricingStale: false }).filter((c) => c.kind === "block").map((c) => c.id)).toEqual(["title", "price"]);
    expect(parsePrice("$1,250")).toBe(1250);
    expect(parsePrice("")).toBeNull();
    expect(parsePrice("-3")).toBeNull();
  });
  it("is enforced by the server, not just the UI", async () => {
    const item = await analyzedItem();
    await expect(svc.approveItem(ctx, item.id, { approved_price: 20 })).rejects.toMatchObject({ status: 422 });
    const ok = await svc.approveItem(ctx, item.id, { approved_price: 20, acknowledged: ["missing_info"] });
    expect(ok.approval_record?.acknowledged).toEqual(["missing_info"]);
    expect(ok.approval_record?.price_basis).toBe("operator");
    expect(ok.field_sources.title).toBe("ai_accepted"); // approving accepts the visible wording
  });
});

describe("approved-item lock", () => {
  it("rejects content, photo, evidence and pricing changes until reopened; keeps the approval record", async () => {
    const item = await analyzedItem();
    await sold(item.id);
    const approved = await svc.approveItem(ctx, item.id, { approved_price: 30, acknowledged: ["missing_info"] });
    const photoList = await repo.listPhotos(item.id);
    const lock = { status: 409 };
    await expect(svc.updateItemFields(ctx, item.id, { title: "Changed" })).rejects.toMatchObject(lock);
    await expect(sold(item.id, 99)).rejects.toMatchObject(lock);
    await expect(svc.removePhoto(ctx, item.id, photoList[0].id)).rejects.toMatchObject(lock);
    await expect(svc.reorderPhotos(ctx, item.id, { primary_photo_id: photoList[1].id })).rejects.toMatchObject(lock);
    await expect(svc.generatePricing(item.id, ctx)).rejects.toMatchObject(lock);
    await expect(svc.queueAnalysis(ctx, item.id)).rejects.toMatchObject(lock);
    // Room and internal notes don't change what was approved.
    expect((await svc.updateItemFields(ctx, item.id, { location: "Garage", operator_notes: "Shelf 2" })).location).toBe("Garage");

    const reopened = await svc.reopenItem(ctx, item.id);
    expect(reopened.status).toBe("needs_review");
    expect(reopened.approval_record?.price).toBe(approved.approved_price);
    expect(reopened.draft_price).toBe(30);
    expect((await svc.updateItemFields(ctx, item.id, { title: "Changed" })).title).toBe("Changed");
  });
});

describe("pricing freshness", () => {
  it("marks a recommendation outdated after condition/evidence changes, across reloads", async () => {
    const item = await analyzedItem();
    const comp = await sold(item.id);
    await svc.generatePricing(item.id, ctx);
    let fresh = (await repo.getItem(item.id))!;
    expect(isPricingStale(fresh, await repo.listComparables(item.id))).toBe(false);

    await svc.updateItemFields(ctx, item.id, { condition: "poor" });
    fresh = (await repo.getItem(item.id))!; // simulated reload
    const comps = await repo.listComparables(item.id);
    expect(isPricingStale(fresh, comps)).toBe(true);
    expect(describePricingChanges(fresh.pricing_inputs, fresh, comps)).toEqual(["Condition"]);

    await svc.updateComparable(ctx, item.id, comp.id, { included: false });
    const after = await repo.listComparables(item.id);
    expect(describePricingChanges(fresh.pricing_inputs, fresh, after)).toEqual(["Condition", "Comparables"]);

    // Approving on an outdated suggestion requires an explicit manual-price decision.
    await expect(svc.approveItem(ctx, item.id, { approved_price: 10, acknowledged: ["missing_info"] })).rejects.toThrow(/out of date/);
    const ok = await svc.approveItem(ctx, item.id, { approved_price: 10, acknowledged: ["missing_info", "outdated_price"] });
    expect(ok.approval_record?.suggestion_outdated).toBe(true);
  });

  it("keeps a run-specific evidence snapshot that later edits don't rewrite", async () => {
    const item = await analyzedItem();
    const comp = await sold(item.id, 80);
    await svc.generatePricing(item.id, ctx);
    await svc.updateComparable(ctx, item.id, comp.id, { price: 5, title: "Edited later" });
    const [run] = await repo.listPricingRuns(item.id);
    expect(run.evidence[0]).toMatchObject({ ref: 1, price: 80, title: "Similar", used: true });
    expect(run.input_fingerprint).toBeTruthy();
  });

  it("edits manual comparables fully but only classifies retrieved ones", async () => {
    const item = await analyzedItem();
    const comp = await sold(item.id);
    const edited = await svc.updateComparable(ctx, item.id, comp.id, { title: "Fixed title", url: "javascript:alert(1)", price_type: "asking" });
    expect(edited).toMatchObject({ title: "Fixed title", url: null, price_type: "asking", ref_number: comp.ref_number });
    const [lead] = await repo.addComparables([{ ...comp, id: undefined, source_type: "ebay", retrieval_method: "ebay_browse_api", included: false } as never]);
    await expect(svc.updateComparable(ctx, item.id, lead.id, { title: "x" })).rejects.toThrow(/Only comparables you entered/);
    expect(lead.ref_number).toBe(comp.ref_number + 1);
  });
});

describe("analysis runs", () => {
  it("claims atomically: simultaneous requests start one run", async () => {
    const { item } = await svc.createItem(ctx, saleId, { client_request_id: `rel-${++seq}`, quick_label: "vase" });
    await photos.savePhoto(item, { buffer: fixture("lamp-full.jpg"), type: "image/jpeg", name: "a.jpg" });
    const [a, b] = await Promise.all([svc.queueAnalysis(ctx, item.id), svc.queueAnalysis(ctx, item.id)]);
    expect([a.alreadyRunning, b.alreadyRunning].sort()).toEqual([false, true]);
    expect(a.runId).toBe(b.runId);
    expect(await repo.listAnalysisRuns(item.id)).toHaveLength(1);
  });

  it("lets a stalled run be retried and discards the superseded result at every stage", async () => {
    const { item } = await svc.createItem(ctx, saleId, { client_request_id: `rel-${++seq}`, quick_label: "clock [slow]" });
    await photos.savePhoto(item, { buffer: fixture("lamp-full.jpg"), type: "image/jpeg", name: "a.jpg" });
    const first = await svc.queueAnalysis(ctx, item.id);
    const slowRun = queue.runJobNow(first.jobId!); // takes ~3 s
    await new Promise((r) => setTimeout(r, 100)); // let the worker start
    expect(analysisTiming((await repo.getItem(item.id))!, Date.now() + 2500, 2000)).toBe("stalled");
    await new Promise((r) => setTimeout(r, 2100)); // exceeds ANALYSIS_STALE_MS
    const retry = await svc.queueAnalysis(ctx, item.id);
    expect(retry.alreadyRunning).toBe(false);
    await queue.runJobNow(retry.jobId!);
    await slowRun; // finishes later but is superseded
    const final = (await repo.getItem(item.id))!;
    expect(final.current_analysis_run_id).toBe(retry.runId);
    expect(final.status).not.toBe("analyzing");
    expect(final.ai_status).toBe("succeeded");
    expect(await repo.listPhotos(item.id)).toHaveLength(1);
    expect((await repo.listItems(saleId)).filter((i) => i.id === item.id)).toHaveLength(1);
  }, 15_000);

  it("analyzes only the operator's chosen photos, up to the limit", async () => {
    const { item } = await svc.createItem(ctx, saleId, { client_request_id: `rel-${++seq}`, quick_label: "mixer" });
    for (const f of ["lamp-full.jpg", "lamp-label.jpg", "lamp-damage.jpg"]) await photos.savePhoto(item, { buffer: fixture(f), type: "image/jpeg", name: f });
    const list = await repo.listPhotos(item.id);
    await expect(svc.setAnalysisPhotos(ctx, item.id, Array(9).fill(list[0].id).map((id, i) => (i ? `${id}-${i}` : id)))).resolves.toBeTruthy();
    await svc.setAnalysisPhotos(ctx, item.id, [list[2].id, list[0].id]);
    const { jobId } = await svc.queueAnalysis(ctx, item.id);
    await queue.runJobNow(jobId!);
    const done = (await repo.getItem(item.id))!;
    expect(done.analyzed_photo_ids).toEqual([list[0].id, list[2].id]); // photo order preserved
    const [run] = await repo.listAnalysisRuns(item.id);
    expect(run.input_summary).toMatchObject({ photo_count: 2, total_photos: 3 });
  });
});

describe("photos", () => {
  it("never duplicates a retried upload and keeps selection order, not completion order", async () => {
    const { item } = await svc.createItem(ctx, saleId, { client_request_id: `rel-${++seq}` });
    const second = await photos.savePhoto(item, { buffer: fixture("lamp-label.jpg"), type: "image/jpeg", name: "2.jpg", clientUploadId: "u2", position: 2_000 });
    const first = await photos.savePhoto(item, { buffer: fixture("lamp-full.jpg"), type: "image/jpeg", name: "1.jpg", clientUploadId: "u1", position: 1_000 });
    const again = await photos.savePhoto(item, { buffer: fixture("lamp-full.jpg"), type: "image/jpeg", name: "1.jpg", clientUploadId: "u1", position: 1_000 });
    expect(again.created).toBe(false);
    expect(again.photo.id).toBe(first.photo.id);
    const list = await repo.listPhotos(item.id);
    expect(list.map((p) => p.id)).toEqual([first.photo.id, second.photo.id]);
    expect((await repo.getItem(item.id))!.primary_photo_id).toBe(first.photo.id);
  });
});

describe("evidence guardrails", () => {
  it("rejects non-USD comparables from USD pricing with an explanation", () => {
    const eur = makeComp({ currency: "EUR", price: 50 });
    expect(assessComparable(eur)).toMatchObject({ usable: false });
    expect(assessComparable(eur).reason).toMatch(/EUR/);
    const r = rulesRecommendation(makeItem(), [eur]);
    expect(r.evidence_quality).toBe("insufficient");
    expect(r.warnings.join(" ")).toMatch(/not in US dollars/);
  });
  it("never grades demo-only evidence as strong, even on the rules fallback", () => {
    const demo = [1, 2, 3].map(() => makeComp({ source_type: "demo_fixture", price_type: "sold" }));
    expect(rulesRecommendation(makeItem(), demo).evidence_quality).toBe("weak");
  });
  it("requires an explicit sold/asking choice for manual comparables", () => {
    expect(ComparableInputSchema.safeParse({ source_name: "eBay", title: "x", price: 5 }).success).toBe(false);
    expect(ComparableInputSchema.safeParse({ source_name: "eBay", title: "x", price: 5, price_type: "unknown" }).success).toBe(false);
  });
});

describe("sales", () => {
  it("partial updates never erase omitted fields", () => {
    const patch = definedOnly(UpdateSaleSchema.parse({ name: "Renamed" }));
    expect(patch).toEqual({ name: "Renamed" });
    expect(definedOnly(UpdateSaleSchema.parse({ address: "" }))).toEqual({ address: null });
  });
  it("deleting a sale removes its stored photo files", async () => {
    const other = await repo.createSale({ workspace_id: ctx.workspaceId, name: "Temp", address: null, city: null, state: null, zip: null, start_date: null, end_date: null, notes: null });
    const { item } = await svc.createItem(ctx, other.id, { client_request_id: `rel-${++seq}` });
    const { photo } = await photos.savePhoto(item, { buffer: fixture("lamp-full.jpg"), type: "image/jpeg", name: "a.jpg" });
    const storage = (await import("@/lib/db")).getStorage();
    expect(await storage.get(photo.storage_path)).not.toBeNull();
    await svc.deleteSale(ctx, other.id);
    expect(await storage.get(photo.storage_path)).toBeNull();
    expect(await storage.get(photo.thumb_path!)).toBeNull();
    expect(await repo.getItem(item.id)).toBeNull();
  });
});
