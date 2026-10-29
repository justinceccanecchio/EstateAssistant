/**
 * Company platform: estimates math, import grouping, CSV import, roles,
 * plan access, accounts (last owner, seats), bulk approval policy,
 * sale-day selling, settlement and company isolation.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_ASSUMPTIONS } from "@/config/estimates";
import { can } from "@/lib/auth/permissions";
import { csvToItems, parseCsv } from "@/lib/csv-import";
import { assumptionsFromHistory, computeEstimate, dayFactor, resolveAssumptions } from "@/lib/estimates";
import { groupByTime, mergeWithPrevious, splitAt } from "@/lib/import-grouping";
import { tagFriendly } from "@/lib/pricing/round";
import type { Workspace } from "@/lib/types";

// Modules that read env (billing, db, services) are imported dynamically below,
// AFTER DATA_DIR points at a temp folder — static imports would run first.

const dataDir = mkdtempSync(path.join(os.tmpdir(), "ea-b2b-"));
process.env.DATA_DIR = dataDir;
process.env.AI_PROVIDER = "mock";
// These tests cover plan rules, which are kept for later but switched off in this release.
process.env.BILLING_ENABLED = "true";
process.env.DEMO_SEED = "false";
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

const item = (over: Record<string, unknown> = {}) =>
  ({ id: Math.random().toString(36), category: "Furniture", location: null, status: "approved", approved_price: 100, draft_price: null, suggested_tag_price: null, represents_count: 1, sell_status: "available", ...over }) as never;

describe("estimate math", () => {
  const a = resolveAssumptions({ sell_through: { default: 0.5, Furniture: 0.5 }, day_shares: [0.5, 0.5], day_discounts: [0, 0.5], sell_through_band: 0.1 });
  it("applies sell-through, day discounts, commission and fees", () => {
    const r = computeEstimate({ items: [item(), item({ approved_price: 300 })], assumptions: a, commissionPct: 30, fees: [{ label: "Ads", amount: 10 }] });
    expect(dayFactor(a)).toBeCloseTo(0.75);
    expect(r.listValue).toBe(400);
    expect(r.gross.expected).toBe(150); // 400 × 0.5 × 0.75
    expect(r.gross.low).toBe(120); // 0.4
    expect(r.gross.high).toBe(180); // 0.6
    expect(r.commission.expected).toBe(45);
    expect(r.net.expected).toBe(95);
    expect(r.byDay.map((d) => d.gross)).toEqual([100, 50]);
  });
  it("leaves unpriced and outdated-suggestion items out, counting them separately", () => {
    const r = computeEstimate({ items: [item(), item({ status: "needs_review", approved_price: null }), item({ status: "ready", approved_price: null, suggested_tag_price: 50, pricingStale: true })], assumptions: a, commissionPct: 0 });
    expect(r.priced.count).toBe(1);
    expect(r.unpriced).toBe(2);
  });
  it("multiplies walkthrough entries and widens with rough guesses", () => {
    const r = computeEstimate({ items: [item({ approved_price: 2, represents_count: 50 })], rough: [{ category: null, count: 100, low_each: 1, high_each: 3 }], assumptions: a, commissionPct: 0 });
    expect(r.listValue).toBe(300); // 100 + mid 200
    expect(r.gross.low).toBeCloseTo(100 * 0.4 * 0.75 + 100 * 0.4 * 0.75);
    expect(r.gross.high).toBeCloseTo(100 * 0.6 * 0.75 + 300 * 0.6 * 0.75);
    expect(r.rough.things).toBe(100);
  });
  it("never reports a negative net", () => {
    expect(computeEstimate({ items: [], assumptions: a, commissionPct: 35, fees: [{ label: "x", amount: 500 }] }).net.low).toBe(0);
  });
  it("learns sell-through and discounts from finished sales, only with enough data", () => {
    const listed = Array.from({ length: 40 }, (_, i) => ({ id: `i${i}`, category: i < 20 ? "Tools & Hardware" : "Books & Media" }));
    const sold = listed.filter((_, i) => i < 18 || i === 25).map((l, n) => ({ item_id: l.id, sale_day: n < 10 ? 1 : 2, discount_pct: n < 10 ? 0 : 50, voided_at: null }));
    const h = assumptionsFromHistory(listed, sold)!;
    expect(h.assumptions.sell_through!["Tools & Hardware"]).toBe(0.9);
    expect(h.assumptions.sell_through!["Books & Media"]).toBe(0.05);
    expect(h.assumptions.day_discounts).toEqual([0, 0.5]);
    expect(assumptionsFromHistory(listed.slice(0, 5), sold.slice(0, 3))).toBeNull();
  });
  it("defaults are sane", () => {
    expect(DEFAULT_ASSUMPTIONS.day_shares.reduce((s, x) => s + x, 0)).toBeCloseTo(1);
  });
});

describe("bulk import grouping", () => {
  const f = (name: string, t: number | null) => ({ key: name, name, time: t });
  it("groups photos taken close together and splits on gaps", () => {
    const g = groupByTime([f("c", 100_000), f("a", 0), f("b", 5_000), f("d", null)], 20);
    expect(g.map((x) => x.map((p) => p.name))).toEqual([["a", "b"], ["c"], ["d"]]);
  });
  it("merges and splits", () => {
    const g = groupByTime([f("a", 0), f("b", 1000), f("c", 2000)], 20);
    const split = splitAt(g, 0, 1);
    expect(split.map((x) => x.length)).toEqual([1, 2]);
    expect(mergeWithPrevious(split, 1).map((x) => x.length)).toEqual([3]);
  });
  it("caps very long bursts", () => {
    expect(groupByTime(Array.from({ length: 30 }, (_, i) => f(`p${i}`, i * 1000)), 20, 12).map((x) => x.length)).toEqual([12, 12, 6]);
  });
});

describe("CSV import", () => {
  it("parses quotes, flexible headers and reports bad rows", () => {
    expect(parseCsv('a,"b ""q"", c"\r\n1,2')).toEqual([["a", 'b "q", c'], ["1", "2"]]);
    const r = csvToItems("Name,Qty,Room,Tag Price\nLamp,1,Den,$45\n,2,,\nChairs,x,,\nRug,2,Den,1,200");
    expect(r.rows.map((x) => [x.title, x.quantity, x.location, x.price])).toEqual([
      ["Lamp", 1, "Den", 45],
      ["Rug", 2, "Den", 1],
    ]);
    expect(r.errors.map((e) => e.line)).toEqual([3, 4]);
    expect(csvToItems("Price\n5").errors[0].error).toMatch(/Title/);
  });
});

describe("roles and plan access", () => {
  it("staff can capture and sell but not price, approve or see estimates", () => {
    expect(["view", "capture", "sell"].every((p) => can("staff", p as never))).toBe(true);
    expect(["price", "approve", "estimates", "manage_sales", "members", "billing"].some((p) => can("staff", p as never))).toBe(false);
    expect(can("pricer", "approve")).toBe(true);
    expect(can("admin", "billing")).toBe(false);
    expect(can("owner", "billing")).toBe(true);
  });
  it("billing never makes a company read-only; a failed payment on a paid plan shows a message", async () => {
    const { accessState } = await import("@/lib/billing/entitlements");
    const ws = (over: Partial<Workspace>) => ({ is_demo: false, plan: "trial", subscription_status: "trialing", trial_ends_at: null, ...over }) as Workspace;
    expect(accessState(ws({})).writable).toBe(true);
    // An old trial end date in the past no longer locks anyone out.
    expect(accessState(ws({ trial_ends_at: new Date(Date.now() - 86400000).toISOString() })).writable).toBe(true);
    for (const status of ["past_due", "canceled", "incomplete", "active"] as const) expect(accessState(ws({ plan: "unlimited", subscription_status: status })).writable).toBe(true);
    const before = process.env.BILLING_ENABLED;
    process.env.BILLING_ENABLED = "true";
    expect(accessState(ws({ plan: "unlimited", subscription_status: "past_due" })).message).toMatch(/payment didn't go through/);
    expect(accessState(ws({ plan: "unlimited", subscription_status: "active" })).message).toBeNull();
    process.env.BILLING_ENABLED = "false";
    expect(accessState(ws({ plan: "unlimited", subscription_status: "past_due" })).message).toBeNull(); // billing off: nothing to fix
    process.env.BILLING_ENABLED = before;
  });
  it("rounds to tag-friendly prices", () => {
    expect([3.4, 17.6, 43, 138, 612].map(tagFriendly)).toEqual([3, 18, 45, 140, 600]);
  });
});

describe("company services", () => {
  let repo: import("@/lib/db/repository").Repository;
  let accounts: typeof import("@/lib/services/accounts");
  let bulk: typeof import("@/lib/services/bulk");
  let selling: typeof import("@/lib/services/selling");
  let settlement: typeof import("@/lib/services/settlement");
  let items: typeof import("@/lib/services/items");
  let ownerCtx: import("@/lib/auth/context").RequestContext;
  let saleId: string;

  beforeAll(async () => {
    repo = await (await import("@/lib/db")).getRepo();
    accounts = await import("@/lib/services/accounts");
    bulk = await import("@/lib/services/bulk");
    selling = await import("@/lib/services/selling");
    settlement = await import("@/lib/services/settlement");
    items = await import("@/lib/services/items");
    const { user, company } = await accounts.signUp({ company: "Unit Estates", name: "Uma Owner", email: "uma@unit.test", password: "a-long-password" });
    ownerCtx = { workspaceId: company.id, userId: user.id, role: "owner", email: user.email, name: user.name };
    saleId = (await repo.createSale({ workspace_id: company.id, name: "Unit Sale", address: null, city: null, state: null, zip: null, start_date: null, end_date: null, notes: null })).id;
  });

  it("signs up on a trial, rejects duplicate emails and wrong passwords", async () => {
    const ws = (await repo.getWorkspace(ownerCtx.workspaceId))!;
    expect(ws.plan).toBe("trial");
    expect(ws.subscription_status).toBe("trialing");
    await expect(accounts.signUp({ company: "X", name: "Y", email: "UMA@unit.test", password: "a-long-password" })).rejects.toThrow(/already exists/);
    await expect(accounts.signInWithPassword("uma@unit.test", "nope")).rejects.toThrow(/incorrect/);
    expect((await accounts.signInWithPassword("uma@unit.test", "a-long-password")).orgId).toBe(ownerCtx.workspaceId);
  });

  it("never removes or demotes the last owner; team size isn't limited by the pricing", async () => {
    await expect(accounts.changeRole(ownerCtx, ownerCtx.userId!, "admin")).rejects.toThrow(/at least one owner/);
    await expect(accounts.removeMember(ownerCtx, ownerCtx.userId!)).rejects.toThrow(/at least one owner/);
    const company = (await repo.getWorkspace(ownerCtx.workspaceId))!;
    await accounts.createInvite(ownerCtx, company, { email: "a@unit.test", role: "staff" }, "http://x");
    await accounts.createInvite(ownerCtx, company, { email: "b@unit.test", role: "pricer" }, "http://x");
    await expect(accounts.createInvite(ownerCtx, company, { email: "c@unit.test", role: "staff" }, "http://x")).resolves.toBeTruthy();
  });

  it("bulk approve approves only items that pass every check", async () => {
    const created = await repo.createItems(saleId, ownerCtx.workspaceId, [
      { client_request_id: null, fields: { title: "Table", status: "ready", draft_price: 100, category: "Furniture" } },
      { client_request_id: null, fields: { title: "Vase", status: "needs_review", draft_price: 30, missing_information: ["Chip?"] } },
      { client_request_id: null, fields: { title: "Ring", status: "needs_review", draft_price: 90, specialist_review: true } },
      { client_request_id: null, fields: { title: "Box", status: "draft" } },
    ]);
    const r = await bulk.runBulkAction(ownerCtx, saleId, { ids: created.map((i) => i.id) }, { action: "approve" });
    expect(r.affected).toBe(1);
    expect(r.skipped.map((s) => s.item_number).sort()).toEqual([2, 3, 4]);
    const table = (await repo.getItem(created[0].id))!;
    expect(table.status).toBe("approved");
    expect(table.approved_price).toBe(100);
    expect(table.approval_record?.price_basis).toBe("operator");
    const staffCtx = { ...ownerCtx, role: "staff" as const };
    await expect(items.updateItemFields(staffCtx, created[1].id, { draft_price: 1 })).rejects.toThrow();
  });

  it("sells, prevents double-selling, handles partial lots and voids", async () => {
    const [chairs] = await repo.createItems(saleId, ownerCtx.workspaceId, [{ client_request_id: null, quantity: 4, fields: { title: "Chairs", status: "approved", approved_price: 200 } }]);
    const one = await selling.markSold(ownerCtx, chairs.id, { quantity: 1, discount_pct: 25, payment_method: "cash", sale_day: 2 });
    expect(one.record.list_price).toBe(50);
    expect(one.record.sold_price).toBe(37.5);
    expect(one.item.remaining).toBe(3);
    expect((await repo.getItem(chairs.id))!.sell_status).toBe("partially_sold");
    await expect(selling.markSold(ownerCtx, chairs.id, { quantity: 4, discount_pct: 0, payment_method: "card", sale_day: 2 })).rejects.toThrow(/Only 3 left/);
    const rest = await selling.markSold(ownerCtx, chairs.id, { quantity: 3, discount_pct: 0, payment_method: "card", sale_day: 2 });
    expect((await repo.getItem(chairs.id))!.sell_status).toBe("sold");
    await expect(selling.markSold(ownerCtx, chairs.id, { quantity: 1, discount_pct: 0, payment_method: "card", sale_day: 2 })).rejects.toThrow(/already sold/);
    await selling.voidSale(ownerCtx, rest.record.id);
    expect((await repo.getItem(chairs.id))!.quantity_sold).toBe(1);
  });

  it("holds block a sale unless overridden", async () => {
    const [lamp] = await repo.createItems(saleId, ownerCtx.workspaceId, [{ client_request_id: null, fields: { title: "Lamp", status: "approved", approved_price: 20 } }]);
    await selling.setHold(ownerCtx, lamp.id, { name: "Ann", hours: 2 });
    await expect(selling.markSold(ownerCtx, lamp.id, { quantity: 1, discount_pct: 0, payment_method: "cash", sale_day: 1 })).rejects.toThrow(/On hold for Ann/);
    await selling.markSold(ownerCtx, lamp.id, { quantity: 1, discount_pct: 0, payment_method: "cash", sale_day: 1, override_hold: true });
  });

  it("settles: sales + closed buyouts − commission − fees; donations bring in nothing", async () => {
    await repo.updateSale(saleId, { commission_pct: 40, fees: [{ label: "Ads", amount: 5 }] });
    const lot = await settlement.createLot(ownerCtx, saleId, { name: "Rest", disposition: "buyout", all_unsold: true });
    await settlement.updateLot(ownerCtx, saleId, lot.id, { close: true, amount: 50 });
    const s = await settlement.settlement(ownerCtx, saleId);
    expect(s.itemSalesTotal).toBe(37.5 + 20);
    expect(s.lotsTotal).toBe(50);
    expect(s.gross).toBe(107.5);
    expect(s.commission).toBe(43);
    expect(s.net).toBe(59.5);
    expect(s.unsold).toHaveLength(0);
  });

  it("keeps companies apart", async () => {
    const other = { workspaceId: "someone-else", userId: "x", role: "owner" as const };
    await expect(items.loadSale(other, saleId)).rejects.toThrow(/not found/i);
    await expect(bulk.runBulkAction(other, saleId, { ids: [] }, { action: "approve" })).rejects.toThrow(/not found/i);
    await expect(selling.findItems(other, saleId, "1")).rejects.toThrow(/not found/i);
  });

});
