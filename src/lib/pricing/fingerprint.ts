import type { Comparable, Item, PricingInputs } from "../types";

/**
 * Pricing freshness. A suggestion is "outdated" when anything that affects
 * price has changed since it was made: identity, condition, quantity, or
 * the comparable evidence (content or selection). Works on client and server.
 */
const ITEM_FIELDS = [
  "title",
  "category",
  "brand",
  "model",
  "material",
  "condition",
  "condition_notes",
  "functional_status",
  "quantity",
  "is_group",
] as const;

const FIELD_LABELS: Record<(typeof ITEM_FIELDS)[number], string> = {
  title: "Title",
  category: "Category",
  brand: "Brand",
  model: "Model",
  material: "Material",
  condition: "Condition",
  condition_notes: "Condition notes",
  functional_status: "Working status",
  quantity: "Quantity",
  is_group: "Grouped item",
};

type ItemLike = Pick<Item, (typeof ITEM_FIELDS)[number]>;

const norm = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").toLowerCase() || null : (v ?? null));

export function pricingInputs(item: ItemLike, comps: Comparable[]): PricingInputs {
  const fields: PricingInputs["item"] = {};
  for (const f of ITEM_FIELDS) fields[f] = norm(item[f]) as string | number | boolean | null;
  return {
    item: fields,
    comparables: [...comps]
      .sort((a, b) => a.ref_number - b.ref_number || (a.id < b.id ? -1 : 1))
      .map((c) => ({
        id: c.id,
        ref: c.ref_number,
        price: c.price,
        price_type: c.price_type,
        currency: c.currency,
        included: c.included,
        shipping: c.shipping,
        buyer_premium: c.buyer_premium,
        title: c.title,
      })),
  };
}

/** Small, stable, non-cryptographic hash (FNV-1a) of the inputs. */
export function fingerprint(inputs: PricingInputs): string {
  const text = JSON.stringify(inputs);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `v1-${h.toString(16).padStart(8, "0")}`;
}

export function currentFingerprint(item: ItemLike, comps: Comparable[]) {
  return fingerprint(pricingInputs(item, comps));
}

/** True when a suggestion exists and its inputs no longer match. */
export function isPricingStale(item: ItemLike & Pick<Item, "pricing_fingerprint" | "evidence_quality">, comps: Comparable[]): boolean {
  if (!item.pricing_fingerprint || !item.evidence_quality) return false;
  return item.pricing_fingerprint !== currentFingerprint(item, comps);
}

/** Human-readable list of what changed since the suggestion was made. */
export function describePricingChanges(before: PricingInputs | null, item: ItemLike, comps: Comparable[]): string[] {
  if (!before) return [];
  const now = pricingInputs(item, comps);
  const changes: string[] = [];
  for (const f of ITEM_FIELDS) if (JSON.stringify(before.item[f] ?? null) !== JSON.stringify(now.item[f] ?? null)) changes.push(FIELD_LABELS[f]);
  const key = (c: PricingInputs["comparables"][number]) => JSON.stringify(c);
  const a = before.comparables.map(key).sort().join("|");
  const b = now.comparables.map(key).sort().join("|");
  if (a !== b) changes.push("Comparables");
  return changes;
}
