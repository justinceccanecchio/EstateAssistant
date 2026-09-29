import "server-only";
import { DEFAULT_COMMISSION_PCT } from "@/config/estimates";
import { getCompany, type RequestContext } from "../auth/context";
import { isSampleSale } from "../company-totals";
import { getRepo } from "../db";
import { assumptionsFromHistory, computeEstimate, estimatePrice, resolveAssumptions, type EstimateResult } from "../estimates";
import { isPricingStale } from "../pricing/fingerprint";
import type { Comparable, EstimateAssumptions, Fee, Item, ItemPhoto, RoughEntry, Sale, Workspace } from "../types";
import { loadSale } from "./items";

export interface SaleEstimate {
  sale: Sale;
  company: Workspace;
  result: EstimateResult;
  commissionPct: number;
  fees: Fee[];
  rough: RoughEntry[];
  /** What the company's own finished sales suggest, when there's enough history. */
  history: { assumptions: Partial<EstimateAssumptions>; soldCount: number; listedCount: number } | null;
  source: { company: boolean; sale: boolean };
  highlights: { item: Item; price: number; photo: ItemPhoto | null }[];
}

/** Company-wide learned assumptions from completed sales (other than this one). */
export async function companyHistory(workspaceId: string, excludeSaleId?: string) {
  const repo = await getRepo();
  const [sales, items, sold] = await Promise.all([repo.listSales(workspaceId), repo.listWorkspaceItems(workspaceId), repo.selectRows("item_sales", { match: { org_id: workspaceId } })]);
  const company = await repo.getWorkspace(workspaceId);
  const companyIsDemo = company?.is_demo ?? false;
  // A real company only learns from its own real sales; sample sales never feed its estimates.
  const done = new Set(sales.filter((s) => s.status === "completed" && s.id !== excludeSaleId && (companyIsDemo || !isSampleSale(s, false))).map((s) => s.id));
  const listed = items.filter((i) => done.has(i.sale_id) && i.status === "approved" && (companyIsDemo || !i.is_demo));
  return assumptionsFromHistory(listed, sold.filter((s) => done.has(s.sale_id)));
}

export async function saleEstimate(ctx: RequestContext, saleId: string): Promise<SaleEstimate> {
  const sale = await loadSale(ctx, saleId);
  const company = await getCompany(ctx.workspaceId);
  const repo = await getRepo();
  const [items, comps, rough, photos, history] = await Promise.all([
    repo.listItems(sale.id),
    repo.listSaleComparables(sale.id),
    repo.selectRows("rough_entries", { match: { sale_id: sale.id }, order: { field: "created_at", ascending: true } }),
    repo.listSalePhotos(sale.id),
    companyHistory(ctx.workspaceId, sale.id),
  ]);
  const compsBy = new Map<string, Comparable[]>();
  for (const c of comps) compsBy.set(c.item_id, [...(compsBy.get(c.item_id) ?? []), c]);
  const assumptions = resolveAssumptions(company.settings.assumptions, sale.assumptions);
  const commissionPct = sale.commission_pct ?? company.settings.commission_pct ?? DEFAULT_COMMISSION_PCT;
  const fees = sale.fees.length ? sale.fees : (company.settings.default_fees ?? []);
  const estimateItems = items.map((i) => ({ ...i, pricingStale: isPricingStale(i, compsBy.get(i.id) ?? []) }));
  const result = computeEstimate({ items: estimateItems, rough, assumptions, commissionPct, fees });

  const primary = new Map<string, ItemPhoto>();
  for (const p of photos) if (!primary.has(p.item_id) || p.position < primary.get(p.item_id)!.position) primary.set(p.item_id, p);
  const chosen = sale.report_settings?.highlight_item_ids;
  const priced = estimateItems.flatMap((i) => {
    const p = estimatePrice(i);
    return p ? [{ item: i as Item, price: p.price * Math.max(1, i.represents_count), photo: primary.get(i.id) ?? null }] : [];
  });
  const highlights = (chosen?.length ? priced.filter((h) => chosen.includes(h.item.id)) : priced.sort((a, b) => b.price - a.price)).slice(0, 12);

  return {
    sale,
    company,
    result,
    commissionPct,
    fees,
    rough,
    history,
    source: { company: !!company.settings.assumptions, sale: !!sale.assumptions },
    highlights,
  };
}
