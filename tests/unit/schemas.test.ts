import { describe, expect, it } from "vitest";
import { normalizeAnalysis, analysisToFields } from "@/lib/ai/normalize";
import { AnalysisOutputSchema, ComparableInputSchema, CreateSaleSchema, PricingOutputSchema, UpdateItemSchema } from "@/lib/schemas";

const valid = {
  title: "  Brass table lamp  ",
  category: "Lighting",
  description: "Brass-toned lamp with linen shade.",
  brand: "unknown",
  model: null,
  material: "Brass (appears)",
  dimensions_if_visible: null,
  condition_assessment: { grade: "fair", summary: "Tarnish on base. Operation not tested." },
  quantity: 1.4,
  is_group: false,
  field_basis: { brand: "observed", model: "unknown", material: "unknown", era: "unknown" },
  era_or_age: "N/A",
  visible_identifiers: [{ kind: "label", text: " UL LISTED " }, { kind: "other", text: "   " }],
  identification_evidence: [{ statement: "Label appears to read 'UL LISTED'.", basis: "observed" }],
  missing_information: ["Check maker's mark", "check maker's mark", ""],
  search_terms_for_comparables: ["brass table lamp"],
  special_review_recommended: false,
  special_review_reason: "should be dropped",
};

describe("AI analysis output validation", () => {
  it("accepts a well-formed result", () => {
    expect(AnalysisOutputSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects malformed output (wrong types / missing fields / invalid enums)", () => {
    expect(AnalysisOutputSchema.safeParse({ ...valid, category: "Spaceships" }).success).toBe(false);
    expect(AnalysisOutputSchema.safeParse({ ...valid, quantity: "one" }).success).toBe(false);
    const { title: _t, ...missing } = valid;
    void _t;
    expect(AnalysisOutputSchema.safeParse(missing).success).toBe(false);
    expect(() => normalizeAnalysis("not json")).toThrow();
  });

  it("normalizes: unknown strings become null and basis stays consistent", () => {
    const a = normalizeAnalysis(valid);
    expect(a.title).toBe("Brass table lamp");
    expect(a.brand).toBeNull();
    expect(a.field_basis.brand).toBe("unknown"); // no brand → cannot be "observed"
    expect(a.field_basis.material).toBe("inferred"); // value present but basis "unknown" → inferred
    expect(a.era_or_age).toBeNull();
    expect(a.quantity).toBe(1);
    expect(a.visible_identifiers).toEqual([{ kind: "label", text: "UL LISTED" }]);
    expect(a.missing_information).toEqual(["Check maker's mark"]);
    expect(a.special_review_reason).toBeNull();
  });

  it("keeps a specialist reason when review is recommended and maps to item fields", () => {
    const a = normalizeAnalysis({ ...valid, special_review_recommended: true, special_review_reason: null, quantity: 6, is_group: false });
    expect(a.special_review_reason).toBeTruthy();
    expect(a.is_group).toBe(true);
    const fields = analysisToFields(a);
    expect(fields.condition).toBe("fair");
    expect(fields.quantity).toBe(6);
    expect(fields).not.toHaveProperty("functional_status"); // AI never sets functionality
  });
});

describe("pricing recommendation schema", () => {
  it("allows abstention with null prices", () => {
    const r = PricingOutputSchema.safeParse({
      suggested_low: null,
      suggested_high: null,
      suggested_tag_price: null,
      evidence_quality: "insufficient",
      rationale: "Not enough data",
      relevant_comp_ids: [],
      excluded_comp_ids: [],
      important_differences: [],
      missing_information: [],
      specialist_review_recommended: false,
    });
    expect(r.success).toBe(true);
  });
  it("rejects unknown evidence grades", () => {
    expect(PricingOutputSchema.safeParse({ evidence_quality: "93% confident" }).success).toBe(false);
  });
});

describe("request validation", () => {
  it("requires only a sale name", () => {
    expect(CreateSaleSchema.safeParse({ name: "Test Estate Sale" }).success).toBe(true);
    expect(CreateSaleSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(CreateSaleSchema.safeParse({ name: "X", start_date: "2026-10-10", end_date: "2026-10-09" }).success).toBe(false);
  });
  it("requires comparables to be classified as asking/sold/unknown with a price", () => {
    expect(ComparableInputSchema.safeParse({ source_name: "eBay", title: "Lamp", price_type: "sold", price: 40 }).success).toBe(true);
    expect(ComparableInputSchema.safeParse({ source_name: "eBay", title: "Lamp", price: 40 }).success).toBe(false);
    expect(ComparableInputSchema.safeParse({ source_name: "eBay", title: "Lamp", price_type: "sold", price: -5 }).success).toBe(false);
  });
  it("coerces an empty approved price to null", () => {
    expect(UpdateItemSchema.parse({ approved_price: "" }).approved_price).toBeNull();
  });
});
