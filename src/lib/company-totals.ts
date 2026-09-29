import { isActionable } from "./status";
import type { Item, ItemSale, Sale } from "./types";

/**
 * Real business numbers vs sample data. Everything in a demo company is
 * sample data, and so is any sale marked is_demo (older versions could load a
 * sample sale into a real company). Local storage is NOT the same as sample
 * data: a real company's records in the local file are real records.
 */
export function isSampleSale(sale: Pick<Sale, "is_demo">, companyIsDemo: boolean) {
  return companyIsDemo || sale.is_demo;
}

export interface CompanyTotals {
  sales: number;
  activeSales: number;
  items: number;
  needsReview: number;
  analyzing: number;
  approved: number;
  /** Sum of approved tag prices: priced inventory, not money collected. */
  pricedInventory: number;
  /** Money actually recorded at sale-day checkout (voids excluded). */
  soldRevenue: number;
  soldTransactions: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function companyTotals(input: { sales: Sale[]; items: Item[]; itemSales: ItemSale[] }): CompanyTotals {
  const saleIds = new Set(input.sales.map((s) => s.id));
  const items = input.items.filter((i) => saleIds.has(i.sale_id));
  const sold = input.itemSales.filter((r) => saleIds.has(r.sale_id) && !r.voided_at);
  const approved = items.filter((i) => i.status === "approved" && i.approved_price != null);
  return {
    sales: input.sales.length,
    activeSales: input.sales.filter((s) => s.status === "active").length,
    items: items.length,
    needsReview: items.filter((i) => isActionable(i.status)).length,
    analyzing: items.filter((i) => i.status === "analyzing").length,
    approved: approved.length,
    pricedInventory: r2(approved.reduce((s, i) => s + (i.approved_price ?? 0), 0)),
    soldRevenue: r2(sold.reduce((s, r) => s + r.sold_price, 0)),
    soldTransactions: sold.length,
  };
}

/** Split a company's sales into counted (real) and sample sales. */
export function splitSales(sales: Sale[], companyIsDemo: boolean) {
  return {
    counted: sales.filter((s) => !isSampleSale(s, companyIsDemo)),
    sample: sales.filter((s) => isSampleSale(s, companyIsDemo)),
  };
}
