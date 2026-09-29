/** Inventory filter state, shared by the server page (URL parsing) and the client list. */
export type Show = "all" | "review" | "analyzing" | "approved";
export type Sort = "recent" | "price_desc" | "price_asc" | "status" | "number";

export interface InventoryFilters {
  show: Show;
  q: string;
  sort: Sort;
  category: string;
  room: string;
  attention: boolean;
}


export const SHOW_IDS: Show[] = ["all", "review", "analyzing", "approved"];

export function parseFilters(sp: Record<string, string | string[] | undefined>): InventoryFilters {
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const show = str("show") as Show;
  const sort = str("sort") as Sort;
  return {
    show: SHOW_IDS.includes(show) ? show : "all",
    q: str("q").slice(0, 100),
    sort: ["recent", "price_desc", "price_asc", "status", "number"].includes(sort) ? sort : "recent",
    category: str("category"),
    room: str("room"),
    attention: str("attention") === "1",
  };
}

