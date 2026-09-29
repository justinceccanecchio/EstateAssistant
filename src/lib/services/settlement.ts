import "server-only";
import { DEFAULT_COMMISSION_PCT } from "@/config/estimates";
import { getCompany, type RequestContext } from "../auth/context";
import { toCsv } from "../csv";
import { getRepo } from "../db";
import { ServiceError } from "../errors";
import { formatMoney, itemNumber } from "../format";
import type { BulkLot, Fee, Item, ItemSale, Sale, Workspace } from "../types";
import { loadSale } from "./items";
import { remaining, tagPrice } from "./selling";

const r2 = (n: number) => Math.round(n * 100) / 100;

export const DISPOSITION_LABELS: Record<BulkLot["disposition"], string> = {
  bulk_sale: "Bulk lot sale",
  buyout: "Buyout",
  donation: "Donation",
  consignment: "Consignment",
};
const DISPOSITION_STATUS: Record<BulkLot["disposition"], Item["sell_status"]> = {
  bulk_sale: "bulk_lot",
  buyout: "bought_out",
  donation: "donated",
  consignment: "consigned",
};

export interface Settlement {
  sale: Sale;
  company: Workspace;
  records: (ItemSale & { item_number: number; title: string })[];
  itemSalesTotal: number;
  listTotal: number;
  discountsGiven: number;
  byDay: { day: number; count: number; total: number }[];
  byPayment: Record<ItemSale["payment_method"], number>;
  lots: (BulkLot & { itemCount: number; tagValue: number })[];
  lotsTotal: number;
  gross: number;
  commissionPct: number;
  commission: number;
  fees: Fee[];
  feesTotal: number;
  net: number;
  unsold: Item[];
  unsoldTagValue: number;
}

export async function settlement(ctx: RequestContext, saleId: string): Promise<Settlement> {
  const sale = await loadSale(ctx, saleId);
  const company = await getCompany(ctx.workspaceId);
  const repo = await getRepo();
  const [items, records, lots] = await Promise.all([repo.listItems(sale.id), repo.selectRows("item_sales", { match: { sale_id: sale.id } }), repo.selectRows("bulk_lots", { match: { sale_id: sale.id } })]);
  const byId = new Map(items.map((i) => [i.id, i]));
  const valid = records.filter((r) => !r.voided_at).sort((a, b) => (a.sold_at < b.sold_at ? -1 : 1));
  const itemSalesTotal = r2(valid.reduce((s, r) => s + r.sold_price, 0));
  const listTotal = r2(valid.reduce((s, r) => s + r.list_price, 0));
  const byDay = new Map<number, { count: number; total: number }>();
  const byPayment = { cash: 0, card: 0, other: 0 };
  for (const r of valid) {
    const d = byDay.get(r.sale_day) ?? { count: 0, total: 0 };
    d.count += r.quantity;
    d.total += r.sold_price;
    byDay.set(r.sale_day, d);
    byPayment[r.payment_method] += r.sold_price;
  }
  const lotViews = lots.map((l) => ({
    ...l,
    itemCount: l.item_ids.length,
    tagValue: r2(l.item_ids.reduce((s, id) => {
      const i = byId.get(id);
      return s + (i ? (tagPrice(i)?.each ?? 0) * remaining(i) : 0);
    }, 0)),
  }));
  // Only money actually received counts: closed bulk sales and buyouts.
  const lotsTotal = r2(lots.filter((l) => l.status === "closed" && (l.disposition === "bulk_sale" || l.disposition === "buyout")).reduce((s, l) => s + (l.amount ?? 0), 0));
  const gross = r2(itemSalesTotal + lotsTotal);
  const commissionPct = sale.commission_pct ?? company.settings.commission_pct ?? DEFAULT_COMMISSION_PCT;
  const commission = r2((gross * commissionPct) / 100);
  const fees = sale.fees.length ? sale.fees : (company.settings.default_fees ?? []);
  const feesTotal = r2(fees.reduce((s, f) => s + f.amount, 0));
  const unsold = items.filter((i) => remaining(i) > 0 && !i.bulk_lot_id).sort((a, b) => a.item_number - b.item_number);
  return {
    sale,
    company,
    records: valid.map((r) => ({ ...r, item_number: byId.get(r.item_id)?.item_number ?? 0, title: byId.get(r.item_id)?.title ?? byId.get(r.item_id)?.quick_label ?? "Item" })),
    itemSalesTotal,
    listTotal,
    discountsGiven: r2(listTotal - itemSalesTotal),
    byDay: [...byDay.entries()].sort((a, b) => a[0] - b[0]).map(([day, v]) => ({ day, count: v.count, total: r2(v.total) })),
    byPayment: { cash: r2(byPayment.cash), card: r2(byPayment.card), other: r2(byPayment.other) },
    lots: lotViews,
    lotsTotal,
    gross,
    commissionPct,
    commission,
    fees,
    feesTotal,
    net: r2(gross - commission - feesTotal),
    unsold,
    unsoldTagValue: r2(unsold.reduce((s, i) => s + (tagPrice(i)?.each ?? 0) * remaining(i), 0)),
  };
}

/** Put unsold items into a leftovers lot (bulk sale, buyout, donation or consignment). */
export async function createLot(ctx: RequestContext, saleId: string, input: { name: string; disposition: BulkLot["disposition"]; item_ids?: string[]; all_unsold?: boolean; buyer?: string | null; notes?: string | null }) {
  const sale = await loadSale(ctx, saleId);
  const repo = await getRepo();
  const items = await repo.listItems(sale.id);
  const wanted = input.all_unsold ? items.filter((i) => remaining(i) > 0 && !i.bulk_lot_id) : items.filter((i) => input.item_ids?.includes(i.id));
  const eligible = wanted.filter((i) => remaining(i) > 0 && !i.bulk_lot_id);
  if (!eligible.length) throw new ServiceError("No unsold items to add. Items already sold or in another lot are skipped.");
  const lot = await repo.insertRow("bulk_lots", { org_id: ctx.workspaceId, sale_id: sale.id, name: input.name, item_ids: eligible.map((i) => i.id), disposition: input.disposition, buyer: input.buyer ?? null, amount: null, status: "open", notes: input.notes ?? null, closed_at: null });
  await repo.updateItems(eligible.map((i) => i.id), { bulk_lot_id: lot.id, sell_status: DISPOSITION_STATUS[input.disposition], hold: null });
  await repo.logActivity({ workspace_id: ctx.workspaceId, sale_id: sale.id, item_id: null, type: "lot_created", message: `${DISPOSITION_LABELS[input.disposition]} “${input.name}” created with ${eligible.length} items`, metadata: { lot_id: lot.id, by: ctx.userId } });
  return lot;
}

export async function updateLot(ctx: RequestContext, saleId: string, lotId: string, input: { close?: boolean; amount?: number | null; buyer?: string | null; notes?: string | null; dissolve?: boolean }) {
  const sale = await loadSale(ctx, saleId);
  const repo = await getRepo();
  const lot = await repo.getRow("bulk_lots", lotId);
  if (!lot || lot.sale_id !== sale.id) throw new ServiceError("Lot not found.", 404);
  if (input.dissolve) {
    if (lot.status === "closed") throw new ServiceError("This lot is closed. Reopen isn't supported—void it in your books instead.", 409);
    const items = (await repo.listItems(sale.id)).filter((i) => lot.item_ids.includes(i.id));
    await repo.updateItemsEach(items.map((i) => ({ id: i.id, patch: { bulk_lot_id: null, sell_status: i.quantity_sold ? "partially_sold" : "available" } })));
    await repo.deleteRows("bulk_lots", { id: lot.id });
    await repo.logActivity({ workspace_id: ctx.workspaceId, sale_id: sale.id, item_id: null, type: "lot_dissolved", message: `Lot “${lot.name}” dissolved; items are available again`, metadata: { by: ctx.userId } });
    return null;
  }
  const paid = lot.disposition === "bulk_sale" || lot.disposition === "buyout";
  if (input.close && paid && (input.amount ?? lot.amount) == null) throw new ServiceError("Enter the amount received before closing.");
  const updated = await repo.updateRow("bulk_lots", lot.id, {
    ...(input.amount !== undefined ? { amount: input.amount } : {}),
    ...(input.buyer !== undefined ? { buyer: input.buyer } : {}),
    ...(input.notes !== undefined ? { notes: input.notes } : {}),
    ...(input.close ? { status: "closed" as const, closed_at: new Date().toISOString() } : {}),
  });
  if (input.close) await repo.logActivity({ workspace_id: ctx.workspaceId, sale_id: sale.id, item_id: null, type: "lot_closed", message: `${DISPOSITION_LABELS[lot.disposition]} “${lot.name}” closed${updated.amount != null ? ` for ${formatMoney(updated.amount)}` : ""}`, metadata: { by: ctx.userId } });
  return updated;
}

export function settlementCsv(s: Settlement) {
  const rows: (string | number | null)[][] = [["Type", "Item Number", "Title", "Quantity", "Tag Price", "Sold Price", "Discount %", "Payment", "Sale Day", "Sold At"]];
  for (const r of s.records) rows.push(["Item sale", itemNumber(r.item_number), r.title, r.quantity, r.list_price, r.sold_price, r.discount_pct, r.payment_method, r.sale_day, r.sold_at]);
  for (const l of s.lots) rows.push([DISPOSITION_LABELS[l.disposition], null, `${l.name} (${l.itemCount} items)${l.buyer ? ` — ${l.buyer}` : ""}`, l.itemCount, l.tagValue, l.status === "closed" ? l.amount : null, null, null, null, l.closed_at]);
  rows.push([]);
  rows.push(["Summary", null, "Gross", null, null, s.gross]);
  rows.push(["Summary", null, `Commission (${s.commissionPct}%)`, null, null, -s.commission]);
  for (const f of s.fees) rows.push(["Summary", null, f.label, null, null, -f.amount]);
  rows.push(["Summary", null, "Due to client", null, null, s.net]);
  return toCsv(rows);
}

export function unsoldCsv(s: Settlement) {
  return toCsv([["Item Number", "Title", "Category", "Room", "Remaining", "Tag Price Each"], ...s.unsold.map((i) => [itemNumber(i.item_number), i.title ?? i.quick_label, i.category, i.location, remaining(i), tagPrice(i)?.each ?? null])]);
}
