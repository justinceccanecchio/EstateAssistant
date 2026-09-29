import { DEFAULT_ASSUMPTIONS } from "@/config/estimates";
import type { EstimateAssumptions, Fee, Item, ItemSale, RoughEntry } from "./types";

/**
 * Sale estimate math (pure, shared by the estimate page, client report and
 * demo). An estimate is a RANGE built from stated assumptions — never a
 * guarantee:
 *
 *   list value      = tag price × how many things the entry represents
 *   day factor      = Σ day_share[d] × (1 − day_discount[d])
 *   expected gross  = Σ list value × sell_through(category) × day factor
 *   low / high      = same with sell-through ∓ band (clamped to 0–1);
 *                     rough walkthrough entries use their low/high each
 *   net to client   = gross − commission − fees (never below 0)
 *
 * Items with no usable price are counted separately and left out of the
 * totals, so they can't silently inflate or deflate the estimate.
 */

export type EstimateItem = Pick<Item, "id" | "category" | "location" | "status" | "approved_price" | "draft_price" | "suggested_tag_price" | "represents_count" | "sell_status"> & {
  /** Suggestion is out of date (don't use it as a price). */
  pricingStale?: boolean;
};

export interface Range {
  low: number;
  expected: number;
  high: number;
}

export interface EstimateResult {
  listValue: number;
  gross: Range;
  commission: Range;
  fees: number;
  net: Range;
  commissionPct: number;
  byDay: { day: number; share: number; discount: number; gross: number }[];
  byCategory: { category: string; items: number; listValue: number; sellThrough: number; expected: number }[];
  priced: { count: number; approved: number; draft: number; suggested: number };
  unpriced: number;
  rough: { entries: number; things: number; low: number; high: number };
  assumptions: EstimateAssumptions;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Merge company and sale overrides onto defaults, keeping arrays aligned. */
export function resolveAssumptions(...layers: (Partial<EstimateAssumptions> | null | undefined)[]): EstimateAssumptions {
  let out: EstimateAssumptions = { ...DEFAULT_ASSUMPTIONS, sell_through: { ...DEFAULT_ASSUMPTIONS.sell_through } };
  for (const l of layers) {
    if (!l) continue;
    out = {
      sell_through: { ...out.sell_through, ...(l.sell_through ?? {}) },
      day_shares: l.day_shares?.length ? l.day_shares : out.day_shares,
      day_discounts: l.day_discounts?.length ? l.day_discounts : out.day_discounts,
      sell_through_band: l.sell_through_band ?? out.sell_through_band,
    };
  }
  const days = Math.max(1, Math.min(out.day_shares.length, out.day_discounts.length));
  const shares = out.day_shares.slice(0, days);
  const total = shares.reduce((s, x) => s + x, 0) || 1;
  return { ...out, day_shares: shares.map((s) => s / total), day_discounts: out.day_discounts.slice(0, days).map(clamp01) };
}

export function sellThroughFor(a: EstimateAssumptions, category: string | null) {
  return clamp01((category ? a.sell_through[category] : undefined) ?? a.sell_through.default ?? 0.7);
}

export function dayFactor(a: EstimateAssumptions) {
  return a.day_shares.reduce((s, share, d) => s + share * (1 - (a.day_discounts[d] ?? 0)), 0);
}

/** The price an estimate uses: approved, else draft, else a current suggestion. */
export function estimatePrice(i: EstimateItem): { price: number; basis: "approved" | "draft" | "suggested" } | null {
  if (i.status === "approved" && i.approved_price != null) return { price: i.approved_price, basis: "approved" };
  if (i.draft_price != null) return { price: i.draft_price, basis: "draft" };
  if (i.suggested_tag_price != null && !i.pricingStale) return { price: i.suggested_tag_price, basis: "suggested" };
  return null;
}

export function computeEstimate(input: {
  items: EstimateItem[];
  rough?: Pick<RoughEntry, "category" | "count" | "low_each" | "high_each">[];
  assumptions: EstimateAssumptions;
  commissionPct: number;
  fees?: Fee[];
}): EstimateResult {
  const a = input.assumptions;
  const df = dayFactor(a);
  const band = a.sell_through_band;
  let listValue = 0;
  const gross = { low: 0, expected: 0, high: 0 };
  const priced = { count: 0, approved: 0, draft: 0, suggested: 0 };
  let unpriced = 0;
  const cats = new Map<string, { items: number; listValue: number; expected: number; st: number }>();

  for (const i of input.items) {
    const p = estimatePrice(i);
    if (!p) {
      unpriced += 1;
      continue;
    }
    priced.count += 1;
    priced[p.basis] += 1;
    const list = p.price * Math.max(1, i.represents_count ?? 1);
    const st = sellThroughFor(a, i.category);
    listValue += list;
    gross.expected += list * st * df;
    gross.low += list * clamp01(st - band) * df;
    gross.high += list * clamp01(st + band) * df;
    const key = i.category ?? "Uncategorized";
    const c = cats.get(key) ?? { items: 0, listValue: 0, expected: 0, st };
    c.items += 1;
    c.listValue += list;
    c.expected += list * st * df;
    cats.set(key, c);
  }

  const rough = { entries: 0, things: 0, low: 0, high: 0 };
  for (const e of input.rough ?? []) {
    const st = sellThroughFor(a, e.category);
    const lowList = e.count * e.low_each;
    const highList = e.count * e.high_each;
    rough.entries += 1;
    rough.things += e.count;
    rough.low += lowList;
    rough.high += highList;
    listValue += (lowList + highList) / 2;
    // Walkthrough guesses get the wide end of both ranges.
    gross.low += lowList * clamp01(st - band) * df;
    gross.expected += ((lowList + highList) / 2) * st * df;
    gross.high += highList * clamp01(st + band) * df;
  }

  const pct = Math.min(100, Math.max(0, input.commissionPct)) / 100;
  const fees = (input.fees ?? []).reduce((s, f) => s + (Number.isFinite(f.amount) ? f.amount : 0), 0);
  const commission = { low: gross.low * pct, expected: gross.expected * pct, high: gross.high * pct };
  const net = (g: number, c: number) => Math.max(0, g - c - fees);
  const soldShareExpected = gross.expected / (df || 1);

  return {
    listValue: r2(listValue),
    gross: { low: r2(gross.low), expected: r2(gross.expected), high: r2(gross.high) },
    commission: { low: r2(commission.low), expected: r2(commission.expected), high: r2(commission.high) },
    fees: r2(fees),
    net: { low: r2(net(gross.low, commission.low)), expected: r2(net(gross.expected, commission.expected)), high: r2(net(gross.high, commission.high)) },
    commissionPct: pct * 100,
    byDay: a.day_shares.map((share, d) => ({ day: d + 1, share, discount: a.day_discounts[d] ?? 0, gross: r2(soldShareExpected * share * (1 - (a.day_discounts[d] ?? 0))) })),
    byCategory: [...cats.entries()]
      .map(([category, c]) => ({ category, items: c.items, listValue: r2(c.listValue), sellThrough: c.st, expected: r2(c.expected) }))
      .sort((x, y) => y.expected - x.expected),
    priced,
    unpriced,
    rough: { ...rough, low: r2(rough.low), high: r2(rough.high) },
    assumptions: a,
  };
}

/**
 * Learn assumptions from the company's own finished sales: sell-through by
 * category (only where there's enough data), which day things sold, and the
 * discount actually given each day. Returns null when there isn't enough.
 */
export function assumptionsFromHistory(
  listed: Pick<Item, "id" | "category">[],
  sold: Pick<ItemSale, "item_id" | "sale_day" | "discount_pct" | "voided_at">[],
  minPerCategory = 20,
): { assumptions: Partial<EstimateAssumptions>; soldCount: number; listedCount: number } | null {
  const valid = sold.filter((s) => !s.voided_at);
  if (listed.length < minPerCategory || valid.length < 10) return null;
  const soldIds = new Set(valid.map((s) => s.item_id));
  const byCat = new Map<string, { listed: number; sold: number }>();
  for (const i of listed) {
    const c = byCat.get(i.category ?? "default") ?? { listed: 0, sold: 0 };
    c.listed += 1;
    if (soldIds.has(i.id)) c.sold += 1;
    byCat.set(i.category ?? "default", c);
  }
  const sell_through: Record<string, number> = { default: r2(soldIds.size / listed.length) };
  for (const [cat, c] of byCat) if (c.listed >= minPerCategory) sell_through[cat] = r2(c.sold / c.listed);
  const days = Math.max(...valid.map((s) => s.sale_day), 1);
  const day_shares: number[] = [];
  const day_discounts: number[] = [];
  for (let d = 1; d <= days; d++) {
    const on = valid.filter((s) => s.sale_day === d);
    day_shares.push(r2(on.length / valid.length));
    day_discounts.push(on.length ? r2(on.reduce((s, x) => s + x.discount_pct, 0) / on.length / 100) : 0);
  }
  return { assumptions: { sell_through, day_shares, day_discounts }, soldCount: valid.length, listedCount: listed.length };
}
