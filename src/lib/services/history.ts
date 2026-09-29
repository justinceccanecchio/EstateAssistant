import "server-only";
import type { ProviderComparable } from "../comps/types";
import { getRepo } from "../db";
import { CONDITION_LABELS, formatDate } from "../format";
import type { Item } from "../types";

const STOP = new Set(["the", "and", "with", "for", "set", "vintage", "used", "item", "lot", "box", "one", "two", "pieces", "piece", "small", "large"]);

export function tokens(text: string | null | undefined): Set<string> {
  return new Set(
    (text ?? "")
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !STOP.has(w)),
  );
}

/** How similar a past sold item is to this one. 0 = unrelated. */
export function similarity(item: Pick<Item, "title" | "category" | "brand" | "model">, terms: string[], past: Pick<Item, "title" | "category" | "brand" | "model">): number {
  const mine = tokens([item.title, item.brand, item.model, ...terms].join(" "));
  const theirs = tokens([past.title, past.brand, past.model].join(" "));
  let shared = 0;
  for (const t of mine) if (theirs.has(t)) shared += 1;
  if (shared === 0) return 0;
  const sameCategory = item.category && past.category && item.category === past.category ? 1 : 0;
  const sameModel = item.model && past.model && item.model.toLowerCase() === past.model.toLowerCase() ? 2 : 0;
  return shared + sameCategory + sameModel;
}

/**
 * Sold records from this company's OTHER sales that look similar. Returned
 * as candidates (not selected) — the pricer decides whether they match.
 */
export async function findHistoryComparables(item: Item, terms: string[], limit: number): Promise<ProviderComparable[]> {
  const repo = await getRepo();
  const records = (await repo.selectRows("item_sales", { match: { org_id: item.workspace_id } })).filter((r) => !r.voided_at && r.sale_id !== item.sale_id);
  if (!records.length) return [];
  const pastItems = new Map((await repo.listWorkspaceItems(item.workspace_id)).map((i) => [i.id, i]));
  const sales = new Map((await repo.listSales(item.workspace_id)).map((s) => [s.id, s]));
  const scored = records
    .map((r) => ({ r, past: pastItems.get(r.item_id) }))
    .filter((x): x is { r: (typeof records)[number]; past: Item } => Boolean(x.past))
    .map((x) => ({ ...x, score: similarity(item, terms, x.past) }))
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score || (a.r.sold_at < b.r.sold_at ? 1 : -1));
  // Several copies of the same kind of thing add little evidence: keep at most two per title.
  const perTitle = new Map<string, number>();
  const picked = scored
    .filter((x) => {
      const key = (x.past.title ?? x.past.quick_label ?? "").trim().toLowerCase();
      const n = perTitle.get(key) ?? 0;
      perTitle.set(key, n + 1);
      return n < 2;
    })
    .slice(0, Math.min(limit, 4));

  return picked.map(({ r, past }): ProviderComparable => {
    const sale = sales.get(r.sale_id);
    const qtyNote = past.quantity > 1 ? `Sold ${r.quantity} of ${past.quantity}. ` : "";
    return {
      source_name: `Your sale: ${sale?.name ?? "earlier sale"}`,
      source_type: "company_history",
      retrieval_method: "company_history",
      title: past.title ?? past.quick_label ?? "Past item",
      url: null,
      image_url: null,
      price_type: "sold",
      price: r.sold_price,
      currency: "USD",
      shipping: null,
      buyer_premium: null,
      location: sale?.city ?? null,
      sale_date: r.sold_at.slice(0, 10),
      condition: past.condition !== "unknown" ? CONDITION_LABELS[past.condition] : null,
      notes: `${qtyNote}Sold on day ${r.sale_day}${r.discount_pct ? ` at ${Math.round(r.discount_pct)}% off` : ""} (tag ${"$"}${r.list_price}) on ${formatDate(r.sold_at)}.`,
      verified: true,
      match_score: null,
      included: false,
      external_id: `sale-record:${r.id}`,
    };
  });
}
