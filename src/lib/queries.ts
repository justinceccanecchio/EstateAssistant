import "server-only";
import { notFound } from "next/navigation";
import { getRequestContext } from "./auth/context";
import { getRepo } from "./db";
import { saleStats } from "./stats";
import type { Item, ItemPhoto, Sale } from "./types";

export async function getDashboard() {
  const ctx = await getRequestContext();
  const repo = await getRepo();
  const [sales, items] = await Promise.all([repo.listSales(ctx.workspaceId), repo.listWorkspaceItems(ctx.workspaceId)]);
  const bySale = new Map<string, Item[]>();
  for (const i of items) bySale.set(i.sale_id, [...(bySale.get(i.sale_id) ?? []), i]);
  return {
    sales: sales.map((s) => ({ sale: s, stats: saleStats(bySale.get(s.id) ?? []) })),
    totals: saleStats(items),
    activeSales: sales.filter((s) => s.status === "active").length,
  };
}

export async function requireSale(saleId: string): Promise<Sale> {
  const ctx = await getRequestContext();
  const repo = await getRepo();
  const sale = await repo.getSale(ctx.workspaceId, saleId);
  if (!sale) notFound();
  return sale;
}

export function primaryPhotos(photos: ItemPhoto[]): Record<string, ItemPhoto> {
  const map: Record<string, ItemPhoto> = {};
  for (const p of photos) if (!map[p.item_id] || p.position < map[p.item_id].position) map[p.item_id] = p;
  return map;
}

export async function getSaleWorkspace(saleId: string) {
  const sale = await requireSale(saleId);
  const repo = await getRepo();
  const [items, photos, comps] = await Promise.all([repo.listItems(sale.id), repo.listSalePhotos(sale.id), repo.listSaleComparables(sale.id)]);
  const photoCounts: Record<string, number> = {};
  for (const p of photos) photoCounts[p.item_id] = (photoCounts[p.item_id] ?? 0) + 1;
  const compCounts: Record<string, number> = {};
  for (const c of comps) if (c.included) compCounts[c.item_id] = (compCounts[c.item_id] ?? 0) + 1;
  return { sale, items, primary: primaryPhotos(photos), photoCounts, compCounts, stats: saleStats(items) };
}

export async function getItemPage(saleId: string, itemId: string) {
  const sale = await requireSale(saleId);
  const repo = await getRepo();
  const item = await repo.getItem(itemId);
  if (!item || item.sale_id !== sale.id) notFound();
  const [photos, comparables, pricingRuns, analysisRuns, revisions, activity, siblings] = await Promise.all([
    repo.listPhotos(item.id),
    repo.listComparables(item.id),
    repo.listPricingRuns(item.id),
    repo.listAnalysisRuns(item.id),
    repo.listRevisions(item.id),
    repo.listActivity({ itemId: item.id, limit: 50 }),
    repo.listItems(sale.id),
  ]);
  const index = siblings.findIndex((s) => s.id === item.id);
  const nextNeedingReview =
    [...siblings.slice(index + 1), ...siblings.slice(0, index)].find((s) => s.status !== "approved" && s.status !== "analyzing") ?? null;
  return {
    sale,
    item,
    photos,
    comparables,
    latestPricingRun: pricingRuns[0] ?? null,
    analysisRuns,
    revisions,
    activity,
    nav: {
      prev: index > 0 ? siblings[index - 1].id : null,
      next: index < siblings.length - 1 ? siblings[index + 1].id : null,
      nextNeedingReview: nextNeedingReview?.id ?? null,
      position: index + 1,
      total: siblings.length,
    },
  };
}
