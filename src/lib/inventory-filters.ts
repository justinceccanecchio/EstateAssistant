import { itemNumber } from "./format";
import { isActionable } from "./status";
import type { Item } from "./types";

/** Inventory filter state, shared by the server (URL parsing, filtering, paging) and the client list. */
export type Show = "all" | "review" | "analyzing" | "approved" | "unassigned" | "mine";
export type Sort = "recent" | "price_desc" | "price_asc" | "status" | "number";

export interface InventoryFilters {
  show: Show;
  q: string;
  sort: Sort;
  category: string;
  room: string;
  attention: boolean;
  page: number;
}

export const PAGE_SIZE = 60;
export const SHOW_IDS: Show[] = ["all", "review", "analyzing", "approved", "unassigned", "mine"];

export function parseFilters(sp: Record<string, string | string[] | undefined>): InventoryFilters {
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const show = str("show") as Show;
  const sort = str("sort") as Sort;
  const page = Number.parseInt(str("page"), 10);
  return {
    show: SHOW_IDS.includes(show) ? show : "all",
    q: str("q").slice(0, 100),
    sort: ["recent", "price_desc", "price_asc", "status", "number"].includes(sort) ? sort : "recent",
    category: str("category").slice(0, 100),
    room: str("room").slice(0, 100),
    attention: str("attention") === "1",
    page: Number.isFinite(page) && page > 0 ? page : 1,
  };
}

export function toQuery(f: Partial<InventoryFilters>) {
  const p = new URLSearchParams();
  if (f.show && f.show !== "all") p.set("show", f.show);
  if (f.q) p.set("q", f.q);
  if (f.sort && f.sort !== "recent") p.set("sort", f.sort);
  if (f.category) p.set("category", f.category);
  if (f.room) p.set("room", f.room);
  if (f.attention) p.set("attention", "1");
  if (f.page && f.page > 1) p.set("page", String(f.page));
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** Fields the list needs to filter and sort (a subset of Item plus derived flags). */
export type FilterableItem = Pick<
  Item,
  "status" | "title" | "quick_label" | "brand" | "model" | "category" | "location" | "item_number" | "created_at" | "approved_price" | "suggested_tag_price" | "specialist_review" | "missing_information" | "assigned_to"
> & { pricingStale: boolean; photoCount: number };

export function needsAttention(i: FilterableItem) {
  if (i.status === "approved") return false;
  return i.status === "error" || i.specialist_review || i.pricingStale || i.missing_information.length > 0 || i.photoCount === 0;
}

export const SHOW_MATCH: Record<Show, (i: FilterableItem, me: string | null) => boolean> = {
  all: () => true,
  review: (i) => isActionable(i.status),
  analyzing: (i) => i.status === "analyzing",
  approved: (i) => i.status === "approved",
  unassigned: (i) => !i.assigned_to,
  mine: (i, me) => !!me && i.assigned_to === me,
};

const STATUS_ORDER: Record<Item["status"], number> = { error: 0, needs_review: 1, draft: 2, ready: 3, analyzing: 4, approved: 5 };
const price = (i: FilterableItem) => (i.status === "approved" ? i.approved_price : i.pricingStale ? null : i.suggested_tag_price) ?? -1;

/** Filter and sort (no paging). `me` is the current user's email, for room/item assignment. */
export function applyFilters<T extends FilterableItem>(items: T[], f: InventoryFilters, me: string | null = null): T[] {
  const q = f.q.trim().toLowerCase();
  const match = SHOW_MATCH[f.show];
  const list = items.filter((i) => {
    if (!match(i, me)) return false;
    if (f.category && i.category !== f.category) return false;
    if (f.room && i.location !== f.room) return false;
    if (f.attention && !needsAttention(i)) return false;
    if (!q) return true;
    return [i.title, i.quick_label, i.brand, i.model, i.category, i.location, itemNumber(i.item_number), String(i.item_number)]
      .filter(Boolean)
      .some((v) => v!.toLowerCase().includes(q));
  });
  switch (f.sort) {
    case "recent":
      return list.sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.item_number - a.item_number));
    case "price_desc":
      return list.sort((a, b) => price(b) - price(a));
    case "price_asc":
      return list.sort((a, b) => (price(a) < 0 ? 1 : price(b) < 0 ? -1 : price(a) - price(b)));
    case "status":
      return list.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.item_number - b.item_number);
    case "number":
      return list.sort((a, b) => a.item_number - b.item_number);
  }
}

export function countsByShow(items: FilterableItem[], me: string | null): Record<Show, number> {
  const out = {} as Record<Show, number>;
  for (const id of SHOW_IDS) out[id] = items.filter((i) => SHOW_MATCH[id](i, me)).length;
  return out;
}
