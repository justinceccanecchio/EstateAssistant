import { describe, expect, it } from "vitest";
import {
  applyPricingGuardrails,
  assessComparable,
  evidenceWarnings,
  gradeEvidence,
  INSUFFICIENT_MESSAGE,
  rulesRecommendation,
  summarizeComparables,
} from "@/lib/pricing/engine";
import { extractSinglePrice } from "@/lib/comps/providers/webSearch";
import { roundTagPrice, sanitizeUrl } from "@/lib/format";
import { makeComp, makeItem } from "./factories";

const raw = (over: Record<string, unknown> = {}) => ({
  suggested_low: 30,
  suggested_high: 50,
  suggested_tag_price: 40,
  evidence_quality: "moderate" as const,
  rationale: "Based on comparables.",
  relevant_comp_ids: [] as string[],
  excluded_comp_ids: [] as string[],
  important_differences: [],
  missing_information: [],
  specialist_review_recommended: false,
  ...over,
});

describe("comparable classification", () => {
  it("never uses comps with unknown price type, no price, or excluded", () => {
    expect(assessComparable(makeComp({ price_type: "unknown" })).usable).toBe(false);
    expect(assessComparable(makeComp({ price: null })).usable).toBe(false);
    expect(assessComparable(makeComp({ included: false })).usable).toBe(false);
    expect(assessComparable(makeComp({ price_type: "asking" })).kind).toBe("asking");
  });

  it("keeps asking and sold separate", () => {
    const s = summarizeComparables([makeComp({ price_type: "sold" }), makeComp({ price_type: "asking" }), makeComp({ price_type: "asking" })]);
    expect(s.sold).toHaveLength(1);
    expect(s.asking).toHaveLength(2);
  });

  it("grades evidence without fake percentages; strong requires sold data", () => {
    const three = (t: "sold" | "asking") => summarizeComparables([makeComp({ price_type: t }), makeComp({ price_type: t }), makeComp({ price_type: t })]);
    expect(gradeEvidence(three("sold"))).toBe("strong");
    expect(gradeEvidence(three("asking"))).toBe("moderate");
    expect(gradeEvidence(summarizeComparables([makeComp({ price_type: "asking" })]))).toBe("weak");
    expect(gradeEvidence(summarizeComparables([]))).toBe("insufficient");
  });
});

describe("rules-based recommendation", () => {
  it("returns insufficient with null prices and no invented evidence when there are no comps", () => {
    const r = rulesRecommendation(makeItem(), []);
    expect(r.evidence_quality).toBe("insufficient");
    expect(r.suggested_tag_price).toBeNull();
    expect(r.suggested_low).toBeNull();
    expect(r.rationale).toBe(INSUFFICIENT_MESSAGE);
    expect(r.relevant_comp_ids).toEqual([]);
  });

  it("discounts asking prices and warns when no sold prices exist", () => {
    const asking = rulesRecommendation(makeItem({ condition: "excellent" }), [makeComp({ price_type: "asking", price: 100 })]);
    const sold = rulesRecommendation(makeItem({ condition: "excellent" }), [makeComp({ price_type: "sold", price: 100 })]);
    expect(asking.suggested_tag_price!).toBeLessThan(sold.suggested_tag_price!);
    expect(asking.warnings.join(" ")).toMatch(/No verified sold prices/);
    expect(asking.rationale).toMatch(/asking price/);
  });

  it("orders low ≤ tag ≤ high and prices below market for an estate sale", () => {
    const r = rulesRecommendation(makeItem(), [makeComp({ price: 60 }), makeComp({ price: 70 }), makeComp({ price: 65 })]);
    expect(r.evidence_quality).toBe("strong");
    expect(r.suggested_low!).toBeLessThanOrEqual(r.suggested_tag_price!);
    expect(r.suggested_tag_price!).toBeLessThanOrEqual(r.suggested_high!);
    expect(r.suggested_high!).toBeLessThan(65);
  });

  it("ignores unknown-type web leads entirely", () => {
    const r = rulesRecommendation(makeItem(), [makeComp({ price_type: "unknown", price: 500, source_type: "web_search", included: true })]);
    expect(r.evidence_quality).toBe("insufficient");
    expect(r.warnings.join(" ")).toMatch(/unknown price type/);
  });
});

describe("AI pricing guardrails", () => {
  it("forces insufficient when there are no usable comps, even if the AI returns prices", () => {
    const r = applyPricingGuardrails(raw({ evidence_quality: "strong", relevant_comp_ids: ["made-up"] }), makeItem(), []);
    expect(r.evidence_quality).toBe("insufficient");
    expect(r.suggested_tag_price).toBeNull();
  });

  it("drops comparable IDs the AI invented", () => {
    const c = makeComp();
    const r = applyPricingGuardrails(raw({ relevant_comp_ids: [c.id, "unknown:C9"] }), makeItem(), [c]);
    expect(r.relevant_comp_ids).toEqual([c.id]);
    expect(r.warnings.join(" ")).toMatch(/do not exist/);
  });

  it("downgrades 'strong' without at least two relevant sold comparables", () => {
    const a = makeComp({ price_type: "asking" });
    const b = makeComp({ price_type: "asking" });
    const r = applyPricingGuardrails(raw({ evidence_quality: "strong", relevant_comp_ids: [a.id, b.id] }), makeItem(), [a, b]);
    expect(r.evidence_quality).toBe("moderate");
  });

  it("caps demo-only evidence at weak", () => {
    const d = makeComp({ source_type: "demo_fixture" });
    const e = makeComp({ source_type: "demo_fixture" });
    const r = applyPricingGuardrails(raw({ evidence_quality: "strong", relevant_comp_ids: [d.id, e.id] }), makeItem(), [d, e]);
    expect(r.evidence_quality).toBe("weak");
  });

  it("repairs price ordering and clears prices when the AI abstains", () => {
    const c = makeComp();
    const swapped = applyPricingGuardrails(raw({ suggested_low: 80, suggested_high: 20, suggested_tag_price: 100, relevant_comp_ids: [c.id] }), makeItem(), [c]);
    expect(swapped.suggested_low).toBe(20);
    expect(swapped.suggested_high).toBe(80);
    expect(swapped.suggested_tag_price).toBe(80);
    const abstain = applyPricingGuardrails(raw({ evidence_quality: "insufficient", relevant_comp_ids: [c.id] }), makeItem(), [c]);
    expect(abstain.suggested_tag_price).toBeNull();
    expect(abstain.rationale).toContain(INSUFFICIENT_MESSAGE);
  });

  it("discloses shipping and buyer's premium instead of silently removing them", () => {
    const s = summarizeComparables([makeComp({ shipping: 15 }), makeComp({ buyer_premium: 5 })]);
    const w = evidenceWarnings(makeItem(), s).join(" ");
    expect(w).toMatch(/shipping/);
    expect(w).toMatch(/premium/);
  });
});

describe("helpers", () => {
  it("rounds to tag-friendly prices", () => {
    expect(roundTagPrice(3.4)).toBe(3);
    expect(roundTagPrice(43)).toBe(45);
    expect(roundTagPrice(118)).toBe(120);
  });
  it("only allows http(s) URLs", () => {
    expect(sanitizeUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeUrl("data:text/html,hi")).toBeNull();
    expect(sanitizeUrl("www.ebay.com/itm/1")).toBe("https://www.ebay.com/itm/1");
    expect(sanitizeUrl("https://facebook.com/marketplace/item/123")).toBe("https://facebook.com/marketplace/item/123");
  });
  it("extracts a web-search price only when unambiguous", () => {
    expect(extractSinglePrice("Brass lamp $45 local pickup")).toBe(45);
    expect(extractSinglePrice("Lamps from $20 to $80")).toBeNull();
    expect(extractSinglePrice("No price")).toBeNull();
  });
});
