import "server-only";
import { notFound } from "next/navigation";
import { getCompany, requirePageContext } from "./auth/context";
import { companyTotals, splitSales } from "./company-totals";
import { getRepo } from "./db";
import type { InventoryItem } from "@/components/sales/inventory";
import { applyFilters, countsByShow, PAGE_SIZE, type InventoryFilters } from "./inventory-filters";
import { photoUrl } from "./photo-url";
import { isPricingStale } from "./pricing/fingerprint";
import { saleStats } from "./stats";
import { isActionable } from "./status";
import type { Item, ItemPhoto, Sale } from "./types";

export async function getDashboard() {
  const ctx = await requirePageContext();
  const repo = await getRepo();
  const company = await getCompany(ctx.workspaceId);
  const [sales, items, itemSales] = await Promise.all([repo.listSales(ctx.workspaceId), repo.listWorkspaceItems(ctx.workspaceId), repo.selectRows("item_sales", { match: { org_id: ctx.workspaceId } })]);
  const bySale = new Map<string, Item[]>();
  for (const i of items) bySale.set(i.sale_id, [...(bySale.get(i.sale_id) ?? []), i]);
  const withStats = (list: Sale[]) => list.map((s) => ({ sale: s, stats: saleStats(bySale.get(s.id) ?? []) }));
  const isDemoCompany = company.is_demo;
  // In a demo company everything is sample data (shown as such); in a real company sample sales are listed but never counted.
  const { counted, sample } = splitSales(sales, isDemoCompany);
  const shown = isDemoCompany ? sales : counted;
  return {
    isDemoCompany,
    sales: withStats(shown),
    sampleSales: isDemoCompany ? [] : withStats(sample),
    totals: companyTotals({ sales: shown, items, itemSales }),
  };
}

export async function requireSale(saleId: string): Promise<Sale> {
  const ctx = await requirePageContext();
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

/** One page of a sale's inventory, filtered and sorted on the server (sales can have thousands of items). */
export async function getSaleInventory(saleId: string, filters: InventoryFilters) {
  const ctx = await requirePageContext();
  const sale = await requireSale(saleId);
  const repo = await getRepo();
  const [items, photos, comps] = await Promise.all([repo.listItems(sale.id), repo.listSalePhotos(sale.id), repo.listSaleComparables(sale.id)]);
  const photoCounts: Record<string, number> = {};
  for (const p of photos) photoCounts[p.item_id] = (photoCounts[p.item_id] ?? 0) + 1;
  const primary = primaryPhotos(photos);
  const compsByItem = new Map<string, typeof comps>();
  for (const c of comps) compsByItem.set(c.item_id, [...(compsByItem.get(c.item_id) ?? []), c]);
  const rows: InventoryItem[] = items.map((i) => ({
    id: i.id,
    item_number: i.item_number,
    status: i.status,
    title: i.title,
    quick_label: i.quick_label,
    category: i.category,
    brand: i.brand,
    model: i.model,
    suggested_tag_price: i.suggested_tag_price,
    approved_price: i.approved_price,
    draft_price: i.draft_price,
    evidence_quality: i.evidence_quality,
    specialist_review: i.specialist_review,
    missing_information: i.missing_information,
    created_at: i.created_at,
    quantity: i.quantity,
    location: i.location,
    // Effective assignment: the item's own, else its room's.
    assigned_to: i.assigned_to ?? (i.location ? (sale.room_assignments[i.location] ?? null) : null),
    sell_status: i.sell_status,
    photoUrl: primary[i.id] ? photoUrl(primary[i.id], "thumb") : null,
    photoCount: photoCounts[i.id] ?? 0,
    pricingStale: isPricingStale(i, compsByItem.get(i.id) ?? []),
  }));
  const filtered = applyFilters(rows, filters, ctx.userId);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(filters.page, pageCount);
  return {
    sale,
    stats: saleStats(items),
    outdated: rows.filter((r) => r.pricingStale && r.status !== "approved").length,
    errorItemIds: items.filter((i) => i.status === "error").map((i) => i.id),
    page: {
      items: filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
      number: page,
      count: pageCount,
      filteredTotal: filtered.length,
      total: rows.length,
      counts: countsByShow(rows, ctx.userId),
      categories: [...new Set(rows.map((i) => i.category).filter(Boolean) as string[])].sort(),
      rooms: [...new Set(rows.map((i) => i.location).filter(Boolean) as string[])].sort(),
      roomCounts: Object.entries(rows.reduce<Record<string, number>>((m, r) => (r.location ? ((m[r.location] = (m[r.location] ?? 0) + 1), m) : m), {}))
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([room, count]) => ({ room, count })),
      analyzing: rows.some((r) => r.status === "analyzing"),
    },
  };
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
  const nextNeedingReview = [...siblings.slice(index + 1), ...siblings.slice(0, index)].find((s) => isActionable(s.status)) ?? null;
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
