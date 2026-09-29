/**
 * Real business numbers never include sample (demo) data: totals, pricing
 * evidence from past sales, learned estimate assumptions, and the
 * "priced separately above 2,000 items" rule.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { companyTotals, splitSales } from "@/lib/company-totals";
import type { Item, ItemSale, Sale } from "@/lib/types";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "ea-sep-"));
process.env.DATA_DIR = dataDir;
process.env.AI_PROVIDER = "mock";
// These tests cover plan rules, which are kept for later but switched off in this release.
process.env.BILLING_ENABLED = "true";
process.env.DEMO_SEED = "false";
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

const sale = (id: string, over: Partial<Sale> = {}) => ({ id, status: "active", is_demo: false, ...over }) as Sale;
const item = (sale_id: string, over: Partial<Item> = {}) => ({ id: Math.random().toString(36), sale_id, status: "draft", approved_price: null, ...over }) as Item;
const sold = (sale_id: string, price: number, over: Partial<ItemSale> = {}) => ({ sale_id, sold_price: price, voided_at: null, ...over }) as ItemSale;

describe("company totals", () => {
  it("an empty real company is all zeros", () => {
    expect(companyTotals({ sales: [], items: [], itemSales: [] })).toEqual({ sales: 0, activeSales: 0, items: 0, needsReview: 0, analyzing: 0, approved: 0, pricedInventory: 0, soldRevenue: 0, soldTransactions: 0 });
  });
  it("sample sales in a real company are listed separately and never counted", () => {
    const sales = [sale("real"), sale("sample", { is_demo: true })];
    const { counted, sample } = splitSales(sales, false);
    expect(counted.map((s) => s.id)).toEqual(["real"]);
    expect(sample.map((s) => s.id)).toEqual(["sample"]);
    const t = companyTotals({
      sales: counted,
      items: [item("real", { status: "approved", approved_price: 40 }), item("sample", { status: "approved", approved_price: 999 })],
      itemSales: [sold("real", 30), sold("sample", 500), sold("real", 10, { voided_at: "2026-01-01" })],
    });
    expect(t).toMatchObject({ sales: 1, items: 1, approved: 1, pricedInventory: 40, soldRevenue: 30, soldTransactions: 1 });
  });
  it("everything in a demo company is sample data", () => {
    expect(splitSales([sale("a"), sale("b", { is_demo: true })], true).counted).toHaveLength(0);
  });
  it("totals follow real activity as it's added", () => {
    const sales = [sale("s1")];
    const items = [item("s1")];
    expect(companyTotals({ sales, items, itemSales: [] })).toMatchObject({ sales: 1, items: 1, pricedInventory: 0, soldRevenue: 0 });
    items.push(item("s1", { status: "approved", approved_price: 75 }));
    expect(companyTotals({ sales, items, itemSales: [sold("s1", 60)] })).toMatchObject({ items: 2, pricedInventory: 75, soldRevenue: 60 });
  });
});

describe("sample data never becomes real pricing evidence", () => {
  let repo: import("@/lib/db/repository").Repository;
  let history: typeof import("@/lib/services/history");
  let estimates: typeof import("@/lib/services/estimates");
  let orgId: string;
  let currentSale: Sale;

  beforeAll(async () => {
    repo = await (await import("@/lib/db")).getRepo();
    history = await import("@/lib/services/history");
    estimates = await import("@/lib/services/estimates");
    const company = await repo.createWorkspace({ name: "Real Co", plan: "business", subscription_status: "active" });
    orgId = company.id;
    const base = { workspace_id: orgId, address: null, city: null, state: null, zip: null, start_date: null, end_date: null, notes: null };
    // A sample sale loaded into this real company by an older version, with "sold" lamps.
    const sample = await repo.createSale({ ...base, name: "Old sample sale", is_demo: true, status: "completed" });
    const sampleItems = await repo.createItems(
      sample.id,
      orgId,
      Array.from({ length: 30 }, () => ({ client_request_id: null, is_demo: true, fields: { title: "Brass table lamp", category: "Lighting", status: "approved" as const, approved_price: 50 } })),
    );
    await repo.insertRows("item_sales", sampleItems.map((i) => ({ org_id: orgId, sale_id: sample.id, item_id: i.id, quantity: 1, list_price: 50, sold_price: 50, discount_pct: 0, payment_method: "cash" as const, sale_day: 1, sold_by: null, sold_at: new Date().toISOString(), voided_at: null })));
    currentSale = await repo.createSale({ ...base, name: "Real sale" });
  });

  it("past sample sales aren't offered as comparables in a real company", async () => {
    const [lamp] = await repo.createItems(currentSale.id, orgId, [{ client_request_id: null, fields: { title: "Brass table lamp", category: "Lighting" } }]);
    expect(await history.findHistoryComparables(lamp, ["brass lamp"], 5)).toEqual([]);
  });

  it("sample sales don't feed a real company's learned estimate assumptions", async () => {
    expect(await estimates.companyHistory(orgId)).toBeNull();
  });

  it("inside the demo company, sample history is shown but labeled and unverified", async () => {
    const demo = await repo.createWorkspace({ name: "Demo Co", is_demo: true, plan: "business", subscription_status: "active" });
    const base = { workspace_id: demo.id, address: null, city: null, state: null, zip: null, start_date: null, end_date: null, notes: null };
    const past = await repo.createSale({ ...base, name: "Sample past sale", is_demo: true, status: "completed" });
    const [p] = await repo.createItems(past.id, demo.id, [{ client_request_id: null, is_demo: true, fields: { title: "Brass table lamp", category: "Lighting", status: "approved", approved_price: 45 } }]);
    await repo.insertRow("item_sales", { org_id: demo.id, sale_id: past.id, item_id: p.id, quantity: 1, list_price: 45, sold_price: 45, discount_pct: 0, payment_method: "card", sale_day: 1, sold_by: null, sold_at: new Date().toISOString(), voided_at: null });
    const now = await repo.createSale({ ...base, name: "Sample current sale", is_demo: true });
    const [lamp] = await repo.createItems(now.id, demo.id, [{ client_request_id: null, is_demo: true, fields: { title: "Brass table lamp", category: "Lighting" } }]);
    const comps = await history.findHistoryComparables(lamp, ["brass lamp"], 5);
    expect(comps).toHaveLength(1);
    expect(comps[0].source_name).toMatch(/^Sample sale \(demo\)/);
    expect(comps[0].notes).toMatch(/SAMPLE DATA/);
    expect(comps[0].verified).toBe(false);
  });
});

describe("anything over 2,000 items a month is priced separately", () => {
  it("only Professional can turn on extra items, and never past 2,000", async () => {
    const { overagePolicy, assertCanAnalyze } = await import("@/lib/billing/entitlements");
    expect(overagePolicy({ plan: "trial", overage_allowed: false })).toBe("none");
    expect(overagePolicy({ plan: "professional", overage_allowed: false })).toBe("up_to_cap");
    expect(overagePolicy({ plan: "business", overage_allowed: false })).toBe("separate");
    expect(overagePolicy({ plan: "business", overage_allowed: true })).toBe("existing"); // an earlier setting is kept as agreed
    expect(overagePolicy({ plan: "enterprise", overage_allowed: false })).toBe("contract");

    const repo = await (await import("@/lib/db")).getRepo();
    const pro = await repo.createWorkspace({ name: "Pro Co", plan: "professional", subscription_status: "active", overage_allowed: true });
    await expect(assertCanAnalyze(pro, 1000)).resolves.toBeUndefined(); // 1,000 ≤ 2,000 with extra items on
    await expect(assertCanAnalyze(pro, 2001)).rejects.toThrow(/over 2,000 items per month will be priced separately/);
    const biz = await repo.createWorkspace({ name: "Biz Co", plan: "business", subscription_status: "active" });
    await expect(assertCanAnalyze(biz, 2000)).resolves.toBeUndefined();
    await expect(assertCanAnalyze(biz, 2001)).rejects.toThrow(/priced separately/);
  });
});
