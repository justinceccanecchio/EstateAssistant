import { sanitizeUrl } from "../../format";
import type { ComparableInput } from "../../schemas";
import type { ProviderComparable } from "../types";

/** Known sources for the manual entry dropdown. Facebook Marketplace is manual-only (no public API). */
export const MANUAL_SOURCES = [
  "eBay",
  "Facebook Marketplace",
  "Craigslist",
  "Etsy",
  "Online auction",
  "Local estate sale",
  "Antique shop",
  "Retail store",
  "Other",
] as const;

/**
 * Manual comparable entry — the always-available, fully working source.
 * The operator typed it, so it is marked verified; the URL is stored only
 * after validation and is never fetched by the server.
 */
export function manualComparable(input: ComparableInput): ProviderComparable {
  return {
    source_name: input.source_name,
    source_type: "manual",
    retrieval_method: "manual_entry",
    title: input.title,
    url: sanitizeUrl(input.url),
    image_url: null,
    price_type: input.price_type,
    price: input.price,
    currency: "USD",
    shipping: input.shipping ?? null,
    buyer_premium: input.buyer_premium ?? null,
    location: input.location,
    sale_date: input.sale_date,
    condition: input.condition,
    notes: input.notes,
    verified: true,
    match_score: null,
    included: true,
    external_id: null,
  };
}
