import { AnalysisOutputSchema, type AnalysisOutput } from "../schemas";

const MAX_LIST = 12;

function clean(value: string | null | undefined, max: number): string | null {
  if (value == null) return null;
  const v = value.replace(/\s+/g, " ").trim();
  if (!v || /^(unknown|n\/a|none|null|not visible|not determinable)$/i.test(v)) return null;
  return v.slice(0, max);
}

function cleanList(values: string[], max = 300): string[] {
  const out: string[] = [];
  for (const v of values) {
    const c = clean(v, max);
    if (c && !out.some((o) => o.toLowerCase() === c.toLowerCase())) out.push(c);
    if (out.length >= MAX_LIST) break;
  }
  return out;
}

/**
 * Validate and tidy a raw AI analysis. Throws a ZodError if the shape is
 * wrong (treated as "malformed" by the caller). Makes the basis flags
 * consistent with the values so the UI never shows an "observed" brand
 * that is actually null.
 */
export function normalizeAnalysis(raw: unknown): AnalysisOutput {
  const a = AnalysisOutputSchema.parse(raw);
  const brand = clean(a.brand, 120);
  const model = clean(a.model, 120);
  const material = clean(a.material, 120);
  const era = clean(a.era_or_age, 120);
  const fixBasis = (value: string | null, basis: AnalysisOutput["field_basis"]["brand"]) =>
    value == null ? "unknown" : basis === "unknown" ? "inferred" : basis;
  const quantity = Number.isFinite(a.quantity) ? Math.min(10000, Math.max(1, Math.round(a.quantity))) : 1;

  return {
    ...a,
    title: clean(a.title, 120) ?? "Unidentified item",
    description: clean(a.description, 2000) ?? "",
    brand,
    model,
    material,
    dimensions_if_visible: clean(a.dimensions_if_visible, 200),
    era_or_age: era,
    condition_assessment: {
      grade: a.condition_assessment.grade,
      summary: clean(a.condition_assessment.summary, 1000) ?? "",
    },
    quantity,
    is_group: a.is_group || quantity > 1,
    field_basis: {
      brand: fixBasis(brand, a.field_basis.brand),
      model: fixBasis(model, a.field_basis.model),
      material: fixBasis(material, a.field_basis.material),
      era: fixBasis(era, a.field_basis.era),
    },
    visible_identifiers: a.visible_identifiers
      .map((v) => ({ kind: v.kind, text: clean(v.text, 200) ?? "" }))
      .filter((v) => v.text)
      .slice(0, MAX_LIST),
    identification_evidence: a.identification_evidence
      .map((e) => ({ basis: e.basis, statement: clean(e.statement, 400) ?? "" }))
      .filter((e) => e.statement)
      .slice(0, MAX_LIST),
    missing_information: cleanList(a.missing_information),
    search_terms_for_comparables: cleanList(a.search_terms_for_comparables, 100).slice(0, 6),
    special_review_reason: a.special_review_recommended ? (clean(a.special_review_reason, 400) ?? "Value could vary widely.") : null,
    value_estimate: cleanEstimate(a.value_estimate, a.special_review_recommended),
  };
}

/** Keep a usable, sane estimate range (positive, low ≤ high, both present) or drop it. */
function cleanEstimate(v: AnalysisOutput["value_estimate"], specialist: boolean): AnalysisOutput["value_estimate"] {
  if (!v || specialist) return null;
  const low = v.low != null && Number.isFinite(v.low) ? Math.max(0, v.low) : null;
  const high = v.high != null && Number.isFinite(v.high) ? Math.max(0, v.high) : null;
  if (low == null || high == null || high <= 0 || high < low || high > 1_000_000) return null;
  return { low: Math.round(low * 100) / 100, high: Math.round(high * 100) / 100, confidence: v.confidence, reasoning: clean(v.reasoning, 400) ?? "" };
}

/** Item fields an analysis may fill. Fields the operator has edited are left alone. */
export const AI_EDITABLE_FIELDS = [
  "title",
  "category",
  "description",
  "brand",
  "model",
  "material",
  "dimensions",
  "condition",
  "condition_notes",
  "quantity",
  "is_group",
] as const;
export type AiEditableField = (typeof AI_EDITABLE_FIELDS)[number];

export function analysisToFields(a: AnalysisOutput): Record<AiEditableField, unknown> {
  return {
    title: a.title,
    category: a.category,
    description: a.description,
    brand: a.brand,
    model: a.model,
    material: a.material,
    dimensions: a.dimensions_if_visible,
    condition: a.condition_assessment.grade,
    condition_notes: a.condition_assessment.summary || null,
    quantity: a.quantity,
    is_group: a.is_group,
  };
}
