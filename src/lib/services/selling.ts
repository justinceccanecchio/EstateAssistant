import "server-only";
import { getCompany, type RequestContext } from "../auth/context";
import { getRepo } from "../db";
import { resolveAssumptions } from "../estimates";
import { ServiceError } from "../errors";
import { formatMoney, itemNumber } from "../format";
import type { Item, ItemSale, Sale } from "../types";
import { loadItem, loadSale } from "./items";

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Which day of the sale today is (1-based), from the sale's start date. */
export function currentSaleDay(sale: Pick<Sale, "start_date" | "end_date">, now = new Date()): number {
  if (!sale.start_date) return 1;
  const start = new Date(`${sale.start_date}T00:00:00`);
  const days = sale.end_date ? Math.round((new Date(`${sale.end_date}T00:00:00`).getTime() - start.getTime()) / 86_400_000) + 1 : 3;
  const d = Math.floor((now.getTime() - start.getTime()) / 86_400_000) + 1;
  return Math.min(Math.max(1, d), Math.max(1, days));
}

/** Tag price for the whole entry, and per unit. */
export function tagPrice(item: Pick<Item, "approved_price" | "draft_price" | "quantity" | "status">) {
  const total = item.status === "approved" ? item.approved_price : null;
  if (total == null) return null;
  return { total, each: r2(total / Math.max(1, item.quantity)) };
}

export function remaining(item: Pick<Item, "quantity" | "quantity_sold">) {
  return Math.max(0, item.quantity - item.quantity_sold);
}

function holdActive(item: Pick<Item, "hold">, now = Date.now()) {
  return !!item.hold && new Date(item.hold.expires_at).getTime() > now;
}

export interface SellView {
  id: string;
  item_number: number;
  title: string;
  location: string | null;
  quantity: number;
  remaining: number;
  tag: number | null;
  each: number | null;
  sell_status: Item["sell_status"];
  hold: Item["hold"];
  holdActive: boolean;
}

export function toSellView(i: Item): SellView {
  const t = tagPrice(i);
  return {
    id: i.id,
    item_number: i.item_number,
    title: i.title ?? i.quick_label ?? "Untitled item",
    location: i.location,
    quantity: i.quantity,
    remaining: remaining(i),
    tag: t?.total ?? null,
    each: t?.each ?? null,
    sell_status: i.sell_status,
    hold: i.hold,
    holdActive: holdActive(i),
  };
}

/** Find by tag number (exact first) or text. */
export async function findItems(ctx: RequestContext, saleId: string, q: string): Promise<SellView[]> {
  const sale = await loadSale(ctx, saleId);
  const repo = await getRepo();
  const items = await repo.listItems(sale.id);
  const query = q.trim().toLowerCase().replace(/^#/, "");
  if (!query) return [];
  const n = /^\d+$/.test(query) ? Number(query) : null;
  const exact = n != null ? items.filter((i) => i.item_number === n) : [];
  const text = items.filter((i) => !exact.includes(i) && [i.title, i.quick_label, i.brand, i.location, itemNumber(i.item_number)].some((v) => v?.toLowerCase().includes(query)));
  return [...exact, ...text].slice(0, 20).map(toSellView);
}

export async function markSold(
  ctx: RequestContext,
  itemId: string,
  input: { quantity: number; discount_pct: number; sold_price?: number | null; payment_method: ItemSale["payment_method"]; sale_day: number; override_hold?: boolean },
) {
  const item = await loadItem(ctx, itemId);
  const repo = await getRepo();
  const left = remaining(item);
  if (["bulk_lot", "bought_out", "donated", "consigned"].includes(item.sell_status)) throw new ServiceError("This item is in a leftovers lot. Remove it from the lot first.", 409);
  if (left <= 0) throw new ServiceError(`Item ${itemNumber(item.item_number)} is already sold.`, 409);
  if (input.quantity > left) throw new ServiceError(`Only ${left} left of item ${itemNumber(item.item_number)}.`, 409);
  if (holdActive(item) && !input.override_hold) throw new ServiceError(`On hold for ${item.hold!.name}. Release the hold or confirm to sell anyway.`, 409, { hold: item.hold });
  const tag = tagPrice(item);
  if (!tag && input.sold_price == null) throw new ServiceError("This item has no approved price. Enter the price you sold it for.");
  const list = tag ? r2(tag.each * input.quantity) : r2(input.sold_price!);
  const sold = input.sold_price != null ? r2(input.sold_price) : r2(list * (1 - input.discount_pct / 100));
  const discount = list > 0 ? r2((1 - sold / list) * 100) : 0;

  // Re-check right before writing: another phone may have sold it meanwhile.
  const fresh = (await repo.getItem(item.id))!;
  if (remaining(fresh) < input.quantity) throw new ServiceError(`Someone just sold item ${itemNumber(item.item_number)}. Check what's left.`, 409);
  const quantitySold = fresh.quantity_sold + input.quantity;
  await repo.updateItem(item.id, { quantity_sold: quantitySold, sell_status: quantitySold >= fresh.quantity ? "sold" : "partially_sold", hold: null });
  const record = await repo.insertRow("item_sales", {
    org_id: ctx.workspaceId,
    sale_id: item.sale_id,
    item_id: item.id,
    quantity: input.quantity,
    list_price: list,
    sold_price: sold,
    discount_pct: Math.max(0, discount),
    payment_method: input.payment_method,
    sale_day: input.sale_day,
    sold_by: ctx.userId,
    sold_at: new Date().toISOString(),
    voided_at: null,
  });
  await repo.logActivity({ workspace_id: ctx.workspaceId, sale_id: item.sale_id, item_id: item.id, type: "item_sold", message: `Sold ${input.quantity > 1 ? `${input.quantity} × ` : ""}item ${itemNumber(item.item_number)} for ${formatMoney(sold)} (${input.payment_method})`, metadata: { sale_record_id: record.id, by: ctx.userId } });
  return { record, item: toSellView((await repo.getItem(item.id))!) };
}

export async function voidSale(ctx: RequestContext, recordId: string) {
  const repo = await getRepo();
  const rec = await repo.getRow("item_sales", recordId);
  if (!rec || rec.org_id !== ctx.workspaceId) throw new ServiceError("Sale record not found.", 404);
  if (rec.voided_at) return rec;
  const item = await repo.getItem(rec.item_id);
  const updated = await repo.updateRow("item_sales", rec.id, { voided_at: new Date().toISOString() });
  if (item) {
    const q = Math.max(0, item.quantity_sold - rec.quantity);
    await repo.updateItem(item.id, { quantity_sold: q, sell_status: q === 0 ? "available" : "partially_sold" });
    await repo.logActivity({ workspace_id: ctx.workspaceId, sale_id: rec.sale_id, item_id: item.id, type: "sale_voided", message: `Voided sale of item ${itemNumber(item.item_number)} (${formatMoney(rec.sold_price)})`, metadata: { by: ctx.userId } });
  }
  return updated;
}

export async function setHold(ctx: RequestContext, itemId: string, input: { name: string; phone?: string | null; hours: number } | null) {
  const item = await loadItem(ctx, itemId);
  const repo = await getRepo();
  if (input && remaining(item) <= 0) throw new ServiceError("This item is already sold.", 409);
  const hold = input
    ? { name: input.name, phone: input.phone ?? null, expires_at: new Date(Date.now() + input.hours * 3600_000).toISOString(), created_by: ctx.userId, created_at: new Date().toISOString() }
    : null;
  const updated = await repo.updateItem(item.id, { hold, sell_status: hold ? "held" : item.quantity_sold ? "partially_sold" : "available" });
  await repo.logActivity({ workspace_id: ctx.workspaceId, sale_id: item.sale_id, item_id: item.id, type: hold ? "item_held" : "hold_released", message: hold ? `Item ${itemNumber(item.item_number)} held for ${hold.name}` : `Hold released on item ${itemNumber(item.item_number)}`, metadata: { by: ctx.userId } });
  return toSellView(updated);
}

export interface LiveSummary {
  day: number;
  discounts: number[];
  soldCount: number;
  itemsSold: number;
  gross: number;
  today: number;
  byDay: { day: number; count: number; total: number }[];
  byPayment: Record<ItemSale["payment_method"], number>;
  bySeller: { name: string; count: number; total: number }[];
  remainingTagValue: number;
  availableItems: number;
  recent: (ItemSale & { item_number: number; title: string; seller: string | null })[];
}

export async function liveSummary(ctx: RequestContext, saleId: string): Promise<LiveSummary> {
  const sale = await loadSale(ctx, saleId);
  const company = await getCompany(ctx.workspaceId);
  const repo = await getRepo();
  const [items, records, members] = await Promise.all([repo.listItems(sale.id), repo.selectRows("item_sales", { match: { sale_id: sale.id } }), repo.selectRows("memberships", { match: { org_id: ctx.workspaceId } })]);
  const users = await repo.selectRows("users", { in: { field: "id", values: members.map((m) => m.user_id) } });
  const name = (id: string | null) => users.find((u) => u.id === id)?.name ?? null;
  const valid = records.filter((r) => !r.voided_at);
  const day = currentSaleDay(sale);
  const byDayMap = new Map<number, { count: number; total: number }>();
  const byPayment = { cash: 0, card: 0, other: 0 };
  const bySeller = new Map<string, { count: number; total: number }>();
  for (const r of valid) {
    const d = byDayMap.get(r.sale_day) ?? { count: 0, total: 0 };
    d.count += r.quantity;
    d.total += r.sold_price;
    byDayMap.set(r.sale_day, d);
    byPayment[r.payment_method] += r.sold_price;
    const s = name(r.sold_by) ?? "Unknown";
    const e = bySeller.get(s) ?? { count: 0, total: 0 };
    e.count += r.quantity;
    e.total += r.sold_price;
    bySeller.set(s, e);
  }
  const byId = new Map(items.map((i) => [i.id, i]));
  const open = items.filter((i) => remaining(i) > 0 && !["bulk_lot", "bought_out", "donated", "consigned"].includes(i.sell_status));
  return {
    day,
    discounts: resolveAssumptions(company.settings.assumptions, sale.assumptions).day_discounts,
    soldCount: valid.length,
    itemsSold: items.filter((i) => i.sell_status === "sold").length,
    gross: r2(valid.reduce((s, r) => s + r.sold_price, 0)),
    today: r2(byDayMap.get(day)?.total ?? 0),
    byDay: [...byDayMap.entries()].sort((a, b) => a[0] - b[0]).map(([d, v]) => ({ day: d, count: v.count, total: r2(v.total) })),
    byPayment: { cash: r2(byPayment.cash), card: r2(byPayment.card), other: r2(byPayment.other) },
    bySeller: [...bySeller.entries()].map(([n, v]) => ({ name: n, count: v.count, total: r2(v.total) })).sort((a, b) => b.total - a.total),
    remainingTagValue: r2(open.reduce((s, i) => s + (tagPrice(i)?.each ?? 0) * remaining(i), 0)),
    availableItems: open.length,
    recent: records
      .sort((a, b) => (a.sold_at < b.sold_at ? 1 : -1))
      .slice(0, 15)
      .map((r) => ({ ...r, item_number: byId.get(r.item_id)?.item_number ?? 0, title: byId.get(r.item_id)?.title ?? byId.get(r.item_id)?.quick_label ?? "Item", seller: name(r.sold_by) })),
  };
}
