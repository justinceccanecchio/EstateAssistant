/**
 * This release: no plans or payment in the way (billing off), an ordinary
 * daily safeguard instead, honest AI estimates when there are no
 * comparables, folder grouping, and safe post-sign-in redirects.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { folderOf, groupByFolder, suggestedFolders } from "@/lib/import-grouping";
import { safeNext } from "@/lib/schemas-auth";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "ea-rel-cust-"));
process.env.DATA_DIR = dataDir;
process.env.AI_PROVIDER = "mock";
process.env.DEMO_SEED = "false";
delete process.env.BILLING_ENABLED;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

let repo: import("@/lib/db/repository").Repository;
let ent: typeof import("@/lib/billing/entitlements");
let svc: typeof import("@/lib/services/items");
beforeAll(async () => {
  repo = await (await import("@/lib/db")).getRepo();
  ent = await import("@/lib/billing/entitlements");
  svc = await import("@/lib/services/items");
});

describe("no plans or payment in the way", () => {
  it("no subscription state blocks work, team size is unlimited, and payments can't start", async () => {
    const ws = await repo.createWorkspace({ name: "Open Co", plan: "trial", subscription_status: "trialing" });
    await expect(ent.assertCanAnalyze(ws, 30)).resolves.toBeUndefined(); // the free items are enforced by reservations (item-allowance tests)
    const canceled = await repo.createWorkspace({ name: "Old Co", plan: "professional", subscription_status: "canceled" });
    expect(ent.accessState(canceled).writable).toBe(true); // records kept; nothing blocks work
    expect((await ent.seatUsage(ws)).limit).toBe(Number.POSITIVE_INFINITY);
    expect(() => ent.assertBillingEnabled()).toThrow(/isn't part of this release/);
  });

  it("an ordinary daily safeguard applies instead, with a plain message", async () => {
    process.env.ANALYSIS_DAILY_LIMIT = "3";
    const ws = await repo.createWorkspace({ name: "Busy Co", plan: "trial", subscription_status: "trialing" });
    await expect(ent.assertCanAnalyze(ws, 3)).resolves.toBeUndefined();
    const err = await ent.assertCanAnalyze(ws, 4).catch((e) => e);
    expect(err.message).toMatch(/keep the service reliable/);
    expect(err.message).not.toMatch(/plan|upgrade|free items|trial/i);
    delete process.env.ANALYSIS_DAILY_LIMIT;
  });
});

describe("AI estimate when there are no comparables", () => {
  it("offers a clearly labeled estimate — never presented as comparables", async () => {
    const ws = await repo.createWorkspace({ name: "Est Co", plan: "trial", subscription_status: "trialing" });
    const sale = await repo.createSale({ workspace_id: ws.id, name: "P", address: null, city: null, state: null, zip: null, start_date: null, end_date: null, notes: null });
    const [item] = await repo.createItems(sale.id, ws.id, [
      {
        client_request_id: null,
        fields: {
          title: "Oak side table",
          status: "needs_review",
          ai_draft: { value_estimate: { low: 30, high: 60, confidence: "low", reasoning: "Common solid-wood side table in good shape." } } as never,
        },
      },
    ]);
    const { pricing, provider } = await svc.generatePricing(item.id);
    expect(provider).toBe("ai_estimate");
    expect(pricing.suggested_tag_price).toBe(45);
    expect(pricing.evidence_quality).toBe("weak");
    expect(pricing.rationale).toMatch(/^AI estimate from the photos and general knowledge — not based on comparable sales/);
    expect(pricing.warnings[0]).toMatch(/No comparable sales were found/);
    expect(await repo.listComparables(item.id)).toHaveLength(0); // nothing invented
  });

  it("when listings were found but none is selected, it says so instead of 'none found'", async () => {
    const ws = await repo.createWorkspace({ name: "Found Co", plan: "trial", subscription_status: "trialing" });
    const sale = await repo.createSale({ workspace_id: ws.id, name: "P", address: null, city: null, state: null, zip: null, start_date: null, end_date: null, notes: null });
    const [item] = await repo.createItems(sale.id, ws.id, [
      { client_request_id: null, fields: { title: "Countertop microwave", status: "needs_review", ai_draft: { value_estimate: { low: 20, high: 40, confidence: "low", reasoning: "" } } as never } },
    ]);
    const listing = (price: number) => ({
      item_id: item.id, source_name: "eBay", source_type: "ebay" as const, retrieval_method: "ebay_browse_api", title: "Countertop microwave", url: null, image_url: null,
      price_type: "asking" as const, price, currency: "USD", shipping: null, buyer_premium: null, location: null, sale_date: null, condition: null, notes: null,
      verified: false, match_score: 0.9, included: false, external_id: null,
    });
    await repo.addComparables([listing(55), listing(65)]);
    const { pricing, provider } = await svc.generatePricing(item.id);
    expect(provider).toBe("ai_estimate");
    expect(pricing.warnings[0]).toMatch(/2 listings were found but none are selected for pricing yet/);
    expect(pricing.warnings.join(" ")).not.toMatch(/No comparable sales were found|No usable comparable/);
  });

  it("without an estimate or comparables it says there isn't enough evidence", async () => {
    const ws = await repo.createWorkspace({ name: "None Co", plan: "trial", subscription_status: "trialing" });
    const sale = await repo.createSale({ workspace_id: ws.id, name: "P", address: null, city: null, state: null, zip: null, start_date: null, end_date: null, notes: null });
    const [item] = await repo.createItems(sale.id, ws.id, [{ client_request_id: null, fields: { title: "Box of odds and ends", status: "needs_review" } }]);
    const { pricing } = await svc.generatePricing(item.id);
    expect(pricing.suggested_tag_price).toBeNull();
    expect(pricing.evidence_quality).toBe("insufficient");
  });

  it("drops nonsense estimates and never estimates specialist items", async () => {
    const { normalizeAnalysis } = await import("@/lib/ai/normalize");
    const base = { title: "x", category: "Other", description: "d", brand: null, model: null, material: null, dimensions_if_visible: null, condition_assessment: { grade: "good", summary: "" }, quantity: 1, is_group: false, field_basis: { brand: "unknown", model: "unknown", material: "unknown", era: "unknown" }, era_or_age: null, visible_identifiers: [], identification_evidence: [], missing_information: [], search_terms_for_comparables: [], special_review_recommended: false, special_review_reason: null };
    expect(normalizeAnalysis({ ...base, value_estimate: { low: 80, high: 20, confidence: "low", reasoning: "" } }).value_estimate).toBeNull();
    expect(normalizeAnalysis({ ...base, value_estimate: { low: 10, high: 20, confidence: "medium", reasoning: "ok" } }).value_estimate).toEqual({ low: 10, high: 20, confidence: "medium", reasoning: "ok" });
    expect(normalizeAnalysis({ ...base, special_review_recommended: true, special_review_reason: "art", value_estimate: { low: 10, high: 20, confidence: "low", reasoning: "" } }).value_estimate).toBeNull();
  });
});

describe("uploads and sign-in", () => {
  it("suggests one item per subfolder, and groups loose photos by time", () => {
    const f = (name: string, path: string, time: number) => ({ key: name, name, time, folder: folderOf(path) });
    const files = [f("1.jpg", "House/Lamp/1.jpg", 0), f("2.jpg", "House/Lamp/2.jpg", 1), f("3.jpg", "House/Drill/3.jpg", 2), f("4.jpg", "House/4.jpg", 3), f("5.jpg", "House/5.jpg", 999_000)];
    expect(suggestedFolders(files)).toEqual(["House", "House/Drill", "House/Lamp"]);
    expect(groupByFolder(files).map((g) => g.map((p) => p.name))).toEqual([["3.jpg"], ["1.jpg", "2.jpg"], ["4.jpg"], ["5.jpg"]]);
    expect(suggestedFolders([f("a.jpg", "a.jpg", 0)])).toEqual([]);
  });

  it("only returns to same-site pages after sign-in", () => {
    expect(safeNext("/projects/new")).toBe("/projects/new");
    expect(safeNext("https://evil.example")).toBe("/dashboard");
    expect(safeNext("//evil.example")).toBe("/dashboard");
    expect(safeNext("/api/auth/signout")).toBe("/dashboard");
    expect(safeNext(undefined, "/projects/new")).toBe("/projects/new");
  });
});

describe("saved pricing warnings reflect the listings found now", () => {
  it("replaces an old 'none found' warning with the number of unselected listings", async () => {
    const { currentPricingWarnings } = await import("@/lib/pricing/engine");
    const comp = (included: boolean) => ({ id: crypto.randomUUID(), item_id: "i", ref_number: 1, source_name: "eBay", source_type: "ebay", retrieval_method: "ebay_browse_api", title: "x", url: null, image_url: null, price_type: "asking", price: 50, currency: "USD", shipping: null, buyer_premium: null, location: null, sale_date: null, condition: null, notes: null, verified: false, match_score: 0.9, included, external_id: null, created_at: "" }) as never;
    const old = ["No comparable sales were found. Treat this as a starting point: check it, or add a comparable you trust.", "Condition is unknown."];
    expect(currentPricingWarnings(old, [comp(false), comp(false), comp(false)])).toEqual([
      '3 listings were found but none are selected for pricing yet. Tick "Use for pricing" on the ones that match this item, then choose Update suggestion.',
      "Condition is unknown.",
    ]);
    expect(currentPricingWarnings(old, [])).toEqual(old); // genuinely none found: unchanged
    expect(currentPricingWarnings(old, [comp(true)])).toEqual(old); // a selected listing: the suggestion is re-run instead
  });
});
