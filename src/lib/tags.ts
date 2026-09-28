import type { Item } from "./types";

export const TAG_LAYOUTS = {
  4: { perPage: 4, cols: 2, rows: 2, label: "4 per page (large)" },
  8: { perPage: 8, cols: 2, rows: 4, label: "8 per page" },
} as const;
export type TagLayout = keyof typeof TAG_LAYOUTS;

export function parseLayout(value: string | undefined | null): TagLayout {
  return value === "4" ? 4 : 8;
}

/** Only approved items with an approved price get tags. Never uses AI suggestions. */
export function taggableItems(items: Item[]): Item[] {
  return items
    .filter((i) => i.status === "approved" && i.approved_price != null)
    .sort((a, b) => a.item_number - b.item_number);
}

export function paginate<T>(list: T[], perPage: number): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < list.length; i += perPage) pages.push(list.slice(i, i + perPage));
  return pages;
}

/** Shorten a title for a tag without cutting words in half. */
export function shortTitle(title: string | null, max = 42): string {
  const t = (title ?? "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.5 ? cut.slice(0, space) : cut).replace(/[,;:\-–]+$/, "")}…`;
}

export function tagPrice(value: number): string {
  return Number.isInteger(value) ? `$${value.toLocaleString("en-US")}` : `$${value.toFixed(2)}`;
}
