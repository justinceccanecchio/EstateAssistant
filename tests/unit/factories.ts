import { defaultItemFields } from "@/lib/db/repository";
import type { Comparable, Item } from "@/lib/types";

export function makeItem(over: Partial<Item> = {}): Item {
  return {
    ...defaultItemFields({ sale_id: "sale-1", workspace_id: "ws-1", client_request_id: "req-1" }, 1, "item-1", "2026-01-01T00:00:00.000Z"),
    title: "Brass table lamp",
    category: "Lighting",
    condition: "good",
    ...over,
  };
}

let n = 0;
export function makeComp(over: Partial<Comparable> = {}): Comparable {
  n += 1;
  return {
    id: `comp-${n}`,
    ref_number: n,
    item_id: "item-1",
    source_name: "eBay",
    source_type: "manual",
    retrieval_method: "manual_entry",
    title: "Similar lamp",
    url: null,
    image_url: null,
    price_type: "sold",
    price: 50,
    currency: "USD",
    shipping: null,
    buyer_premium: null,
    location: null,
    sale_date: null,
    condition: null,
    notes: null,
    verified: true,
    match_score: null,
    included: true,
    external_id: null,
    created_at: "2026-01-01T00:00:00.000Z",
    ...over,
  };
}
