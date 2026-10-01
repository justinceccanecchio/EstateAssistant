/**
 * Deterministic pricing logic.
 *
 * Used in three places:
 *  1. As a guardrail around AI pricing output (never trust the model blindly).
 *  2. As the "rules" pricing provider when no AI provider is configured.
 *  3. To compute evidence warnings shown next to every recommendation.
 *
 * Principles: never invent evidence, never treat an asking price as a sold
 * price, and abstain when there is nothing to go on.
 */
import { roundTagPrice } from "../format";
import type { Comparable, EvidenceQuality, EvidenceSnapshot, Item, PricingOutput } from "../types";

export const INSUFFICIENT_MESSAGE =
  "More comparable information is needed before a supported price recommendation can be made.";

/**
 * PROTOTYPE ASSUMPTIONS — rough rules of thumb, not validated market data.
 * Shown to operators so they can judge the numbers themselves.
 */
export const PRICING_ASSUMPTIONS = [
  "Asking prices are counted at about 80% because listings usually sell for less than asking.",
  "Condition adjusts the market figure (e.g. fair ≈ 75%, poor ≈ 50%, unknown ≈ 85%).",
  "Estate-sale tags target roughly 55–85% of the market figure so items sell during a short sale.",
  "Only US-dollar prices are used. Shipping and buyer's premiums are shown but not added.",
];

export const PRICING_CURRENCY = "USD";

/** Asking prices typically overstate what items actually sell for. */
export const ASKING_TO_MARKET_FACTOR = 0.8;
/** Estate sales optimize for selling within a short window, not maximum value. */
export const ESTATE_SALE_FACTOR = { low: 0.55, tag: 0.7, high: 0.85 } as const;

const CONDITION_FACTOR: Record<Item["condition"], number> = {
  new: 1.05,
  excellent: 1,
  good: 0.9,
  fair: 0.75,
  poor: 0.5,
  for_parts: 0.3,
  unknown: 0.85,
};

export type CompClass = "sold" | "asking" | "unknown";

export interface ComparableAssessment {
  comp: Comparable;
  kind: CompClass;
  usable: boolean;
  reason: string | null;
}

/** Decide whether a comparable can contribute to a price, and as what kind of evidence. */
export function assessComparable(comp: Comparable): ComparableAssessment {
  const kind: CompClass = comp.price_type;
  if ((comp.currency || PRICING_CURRENCY).toUpperCase() !== PRICING_CURRENCY)
    return { comp, kind, usable: false, reason: `Priced in ${comp.currency}, not US dollars — not used (no currency conversion)` };
  if (!comp.included) return { comp, kind, usable: false, reason: "Not selected for pricing" };
  if (comp.price == null || !(comp.price > 0)) return { comp, kind, usable: false, reason: "No price recorded" };
  if (kind === "unknown")
    return { comp, kind, usable: false, reason: "Price type unknown — mark it as asking or sold to use it" };
  return { comp, kind, usable: true, reason: null };
}

export interface CompSummary {
  total: number;
  usable: ComparableAssessment[];
  sold: ComparableAssessment[];
  asking: ComparableAssessment[];
  unknownType: number;
  /** Found listings with a usable price that nobody has selected for pricing yet. */
  unselected: number;
  nonUsd: number;
  demoOnly: boolean;
  withShipping: number;
  withPremium: number;
}

export function summarizeComparables(comps: Comparable[]): CompSummary {
  const assessed = comps.map(assessComparable);
  const usable = assessed.filter((a) => a.usable);
  return {
    total: comps.length,
    usable,
    sold: usable.filter((a) => a.kind === "sold"),
    asking: usable.filter((a) => a.kind === "asking"),
    unknownType: assessed.filter((a) => a.comp.included && a.kind === "unknown").length,
    unselected: assessed.filter((a) => !a.comp.included && a.kind !== "unknown" && a.comp.price != null && a.comp.price > 0 && (a.comp.currency || PRICING_CURRENCY).toUpperCase() === PRICING_CURRENCY).length,
    nonUsd: comps.filter((c) => (c.currency || PRICING_CURRENCY).toUpperCase() !== PRICING_CURRENCY).length,
    demoOnly: usable.length > 0 && usable.every((a) => a.comp.source_type === "demo_fixture"),
    withShipping: usable.filter((a) => (a.comp.shipping ?? 0) > 0).length,
    withPremium: usable.filter((a) => (a.comp.buyer_premium ?? 0) > 0).length,
  };
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Evidence grade from the mix of usable comparables. Strong always requires sold data. */
export function gradeEvidence(summary: Pick<CompSummary, "sold" | "asking" | "usable">): EvidenceQuality {
  const sold = summary.sold.length;
  const total = summary.usable.length;
  if (total === 0) return "insufficient";
  if (sold >= 3) return "strong";
  if (sold >= 1 && total >= 2) return "moderate";
  if (total >= 3) return "moderate";
  return "weak";
}

const EVIDENCE_RANK: Record<EvidenceQuality, number> = { insufficient: 0, weak: 1, moderate: 2, strong: 3 };

export function capEvidence(value: EvidenceQuality, cap: EvidenceQuality): EvidenceQuality {
  return EVIDENCE_RANK[value] > EVIDENCE_RANK[cap] ? cap : value;
}

/** Listings were found, but none counts until someone confirms it matches this item. */
export function unselectedWarning(count: number): string {
  return `${count} listing${count === 1 ? " was" : "s were"} found but none ${count === 1 ? "is" : "are"} selected for pricing yet. Tick "Use for pricing" on the ones that match this item, then choose Update suggestion.`;
}

const UNSELECTED_RE = /\d+ listings? (?:was|were) found but none (?:is|are) selected for pricing yet\. Tick "Use for pricing" on the ones that match this item, then choose Update suggestion\./;
const NONE_FOUND_RE = /^(?:No comparable sales were found\..*|No usable comparable prices yet\.)$/;

/**
 * Saved warnings describe the comparables as they were when the suggestion was made.
 * When listings are found but none is selected, show the current count rather than
 * "none found" (suggestions saved before this wording existed said that).
 */
export function currentPricingWarnings(warnings: string[], comps: Comparable[]): string[] {
  const summary = summarizeComparables(comps);
  if (summary.usable.length || !summary.unselected) return warnings;
  const now = unselectedWarning(summary.unselected);
  return [...new Set(warnings.map((w) => (NONE_FOUND_RE.test(w) ? now : w.replace(UNSELECTED_RE, now))))];
}

/** Plain-language warnings shown with every recommendation. Deterministic, never AI-written. */
export function evidenceWarnings(item: Pick<Item, "condition" | "functional_status" | "quantity" | "specialist_review" | "category">, summary: CompSummary): string[] {
  const warnings: string[] = [];
  if (summary.usable.length === 0 && summary.unselected > 0) warnings.push(unselectedWarning(summary.unselected));
  else if (summary.usable.length === 0) warnings.push("No usable comparable prices yet.");
  else if (summary.sold.length === 0) warnings.push("No verified sold prices found — based on asking prices only.");
  if (summary.demoOnly) warnings.push("Demo data only — these comparables are not real market evidence.");
  if (summary.unknownType > 0)
    warnings.push(
      `${summary.unknownType} comparable${summary.unknownType === 1 ? " has" : "s have"} an unknown price type and ${summary.unknownType === 1 ? "was" : "were"} not used.`,
    );
  if (summary.nonUsd > 0)
    warnings.push(`${summary.nonUsd} comparable${summary.nonUsd === 1 ? " is" : "s are"} not in US dollars and ${summary.nonUsd === 1 ? "was" : "were"} not used.`);
  if (item.condition === "unknown") warnings.push("Condition could not be confirmed.");
  if (item.functional_status === "unknown" || item.functional_status === "untested") {
    if (/electronic|appliance|tool/i.test(item.category ?? "")) warnings.push("Operation not tested.");
  }
  if (item.quantity > 1) warnings.push(`Grouped item (${item.quantity} pieces) — check that comparables are for a similar quantity.`);
  if (summary.withShipping > 0)
    warnings.push(`${summary.withShipping} comparable${summary.withShipping === 1 ? " lists" : "s list"} shipping separately; prices shown exclude shipping.`);
  if (summary.withPremium > 0)
    warnings.push(`${summary.withPremium} comparable${summary.withPremium === 1 ? " has" : "s have"} a buyer's premium not included in the price shown.`);
  if (item.specialist_review) warnings.push("Specialist review recommended — ordinary comparables may not capture this item's value.");
  return warnings;
}

/**
 * Rules-based recommendation used when AI pricing is unavailable, and as a
 * transparent baseline. Sold prices are preferred; asking prices are discounted.
 */
export function rulesRecommendation(item: Item, comps: Comparable[]): PricingOutput {
  const summary = summarizeComparables(comps);
  const warnings = evidenceWarnings(item, summary);
  let quality = gradeEvidence(summary);
  if (summary.demoOnly) quality = capEvidence(quality, "weak");

  if (quality === "insufficient") {
    return insufficientResult(item, comps, warnings);
  }

  const soldMedian = median(summary.sold.map((a) => a.comp.price!));
  const askingMedian = median(summary.asking.map((a) => a.comp.price!));
  const marketBasis =
    soldMedian != null && askingMedian != null
      ? soldMedian * 0.7 + askingMedian * ASKING_TO_MARKET_FACTOR * 0.3
      : (soldMedian ?? askingMedian! * ASKING_TO_MARKET_FACTOR);
  const conditionAdj = CONDITION_FACTOR[item.condition];
  const base = marketBasis * conditionAdj;

  const tag = roundTagPrice(base * ESTATE_SALE_FACTOR.tag);
  const low = Math.min(tag, roundTagPrice(base * ESTATE_SALE_FACTOR.low));
  const high = Math.max(tag, roundTagPrice(base * ESTATE_SALE_FACTOR.high));

  const parts: string[] = [];
  if (summary.sold.length)
    parts.push(`${summary.sold.length} sold comparable${summary.sold.length === 1 ? "" : "s"} (median ${fmt(soldMedian!)})`);
  if (summary.asking.length)
    parts.push(
      `${summary.asking.length} asking price${summary.asking.length === 1 ? "" : "s"} (median ${fmt(askingMedian!)}, discounted ${Math.round((1 - ASKING_TO_MARKET_FACTOR) * 100)}% because asking prices are not sales)`,
    );
  const rationale =
    `Based on ${parts.join(" and ")}. ` +
    (item.condition !== "excellent" ? `Adjusted for condition (${item.condition.replace("_", " ")}). ` : "") +
    `Estate-sale pricing targets about ${Math.round(ESTATE_SALE_FACTOR.tag * 100)}% of the market figure so the item sells during the sale.`;

  return {
    suggested_low: low,
    suggested_high: high,
    suggested_tag_price: tag,
    evidence_quality: quality,
    rationale,
    relevant_comp_ids: summary.usable.map((a) => a.comp.id),
    excluded_comp_ids: comps.filter((c) => !summary.usable.some((a) => a.comp.id === c.id)).map((c) => c.id),
    important_differences: [],
    missing_information: item.missing_information ?? [],
    specialist_review_recommended: item.specialist_review,
    warnings,
  };
}

export function insufficientResult(item: Pick<Item, "missing_information" | "specialist_review">, comps: Comparable[], warnings: string[]): PricingOutput {
  return {
    suggested_low: null,
    suggested_high: null,
    suggested_tag_price: null,
    evidence_quality: "insufficient",
    rationale: INSUFFICIENT_MESSAGE,
    relevant_comp_ids: [],
    excluded_comp_ids: comps.map((c) => c.id),
    important_differences: [],
    missing_information: item.missing_information ?? [],
    specialist_review_recommended: item.specialist_review,
    warnings,
  };
}

type RawPricing = Omit<PricingOutput, "warnings">;

/**
 * Validate and constrain an AI pricing result:
 *  - comparable IDs must refer to records we actually supplied
 *  - "strong" requires at least two relevant sold comparables
 *  - prices are ordered and non-negative; abstention clears prices
 *  - with no usable comparables the result is always "insufficient"
 */
export function applyPricingGuardrails(raw: RawPricing, item: Item, comps: Comparable[]): PricingOutput {
  const summary = summarizeComparables(comps);
  const warnings = evidenceWarnings(item, summary);
  if (summary.usable.length === 0) return insufficientResult(item, comps, warnings);

  const usableIds = new Set(summary.usable.map((a) => a.comp.id));
  const knownIds = new Set(comps.map((c) => c.id));
  const relevant = unique(raw.relevant_comp_ids).filter((id) => usableIds.has(id));
  const excluded = unique(raw.excluded_comp_ids).filter((id) => knownIds.has(id) && !relevant.includes(id));
  const droppedIds = raw.relevant_comp_ids.filter((id) => !knownIds.has(id));

  let quality = raw.evidence_quality;
  const relevantSold = summary.sold.filter((a) => relevant.includes(a.comp.id)).length;
  if (relevant.length === 0) quality = "insufficient";
  if (quality === "strong" && relevantSold < 2) quality = "moderate";
  if (relevantSold === 0) quality = capEvidence(quality, "moderate");
  if (summary.demoOnly) quality = capEvidence(quality, "weak");

  if (quality === "insufficient") {
    return {
      ...insufficientResult(item, comps, warnings),
      rationale: raw.rationale?.trim() ? `${raw.rationale.trim()} ${INSUFFICIENT_MESSAGE}` : INSUFFICIENT_MESSAGE,
      important_differences: raw.important_differences,
      missing_information: unique([...raw.missing_information, ...(item.missing_information ?? [])]),
    };
  }

  const nums = [raw.suggested_low, raw.suggested_tag_price, raw.suggested_high].map((n) =>
    n == null || !Number.isFinite(n) || n < 0 ? null : n,
  );
  let [low, tag, high] = nums;
  if (tag == null && low != null && high != null) tag = roundTagPrice((low + high) / 2);
  if (tag == null) return insufficientResult(item, comps, warnings);
  low = low ?? tag;
  high = high ?? tag;
  [low, high] = [Math.min(low, high), Math.max(low, high)];
  tag = Math.min(Math.max(tag, low), high);

  if (droppedIds.length) warnings.push("The AI referenced comparable records that do not exist; they were ignored.");

  return {
    suggested_low: round2(low),
    suggested_high: round2(high),
    suggested_tag_price: round2(tag),
    evidence_quality: quality,
    rationale: raw.rationale.trim(),
    relevant_comp_ids: relevant,
    excluded_comp_ids: excluded,
    important_differences: raw.important_differences,
    missing_information: unique(raw.missing_information),
    specialist_review_recommended: raw.specialist_review_recommended || item.specialist_review,
    warnings,
  };
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}
function round2(n: number) {
  return Math.round(n * 100) / 100;
}
function fmt(n: number) {
  return `$${Math.round(n).toLocaleString("en-US")}`;
}

/** Copy of the comparables at recommendation time, with used/unused flags and references. */
export function evidenceSnapshot(comps: Comparable[], output: Pick<PricingOutput, "relevant_comp_ids">): EvidenceSnapshot[] {
  const used = new Set(output.relevant_comp_ids);
  return [...comps]
    .sort((a, b) => a.ref_number - b.ref_number)
    .map((c) => {
      const a = assessComparable(c);
      return {
        id: c.id,
        ref: c.ref_number,
        source_name: c.source_name,
        source_type: c.source_type,
        title: c.title,
        url: c.url,
        price_type: c.price_type,
        price: c.price,
        currency: c.currency,
        shipping: c.shipping,
        buyer_premium: c.buyer_premium,
        condition: c.condition,
        selected: c.included,
        used: used.has(c.id),
        excluded_reason: used.has(c.id) ? null : (a.reason ?? (c.included ? "Judged not comparable by the recommendation" : null)),
      };
    });
}

export const compRef = (n: number) => `C${n}`;
