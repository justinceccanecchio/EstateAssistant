import type { AnalysisOutput } from "../schemas";
import { CATEGORIES } from "../schemas";
import { rulesRecommendation } from "../pricing/engine";
import { AiError, type AiProvider, type AiResult, type AnalyzeInput, type PriceInput, type RawPricingOutput } from "./provider";

const KEYWORD_CATEGORIES: [RegExp, (typeof CATEGORIES)[number]][] = [
  [/lamp|light|chandelier|sconce/i, "Lighting"],
  [/chair|table|desk|dresser|sofa|cabinet|shelf|bench|stool/i, "Furniture"],
  [/drill|saw|wrench|tool|sander|hammer/i, "Tools & Hardware"],
  [/mixer|blender|toaster|appliance|vacuum/i, "Small Appliances"],
  [/plate|bowl|dish|mug|ceramic|china|vase|glass/i, "Glassware & Ceramics"],
  [/painting|print|frame|art|sculpture/i, "Art & Decor"],
  [/ring|necklace|watch|jewel|bracelet/i, "Jewelry & Watches"],
  [/radio|tv|stereo|speaker|camera|phone/i, "Electronics"],
  [/book|record|vinyl|dvd/i, "Books & Media"],
  [/utensil|pan|pot|kitchen|knife|cookware/i, "Kitchen & Dining"],
];

/**
 * Deterministic test hooks (mock provider only), triggered by the quick label:
 *  "[slow]"       → analysis takes ~3 s (to observe the Analyzing state)
 *  "[stall-once]" → the first analysis of an item hangs for 25 s (to exercise
 *                   stalled-run retry and superseded-result handling)
 */
const stalledOnce = new Set<string>();
async function testingDelay(input: AnalyzeInput) {
  const label = input.hints.quick_label ?? "";
  if (label.includes("[slow]")) await sleep(3000);
  if (label.includes("[stall-once]") && input.itemId && !stalledOnce.has(input.itemId)) {
    stalledOnce.add(input.itemId);
    await sleep(25_000);
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Deterministic offline provider used for automated tests and for demos
 * without an API key. It performs NO image recognition: it builds a clearly
 * labeled placeholder draft from the operator's quick label.
 */
export class MockProvider implements AiProvider {
  readonly name = "mock";
  readonly model = "offline-demo-analyzer";

  async analyzeItem(input: AnalyzeInput): Promise<AiResult<AnalysisOutput>> {
    if (!input.images.length) throw new AiError("no_photos");
    await testingDelay(input);
    const label = input.hints.quick_label?.replace(/\[(slow|stall-once)\]/g, "").trim() || null;
    const category = (label && KEYWORD_CATEGORIES.find(([re]) => re.test(label))?.[1]) || "Other";
    const risky = category === "Art & Decor" || category === "Jewelry & Watches";
    const title = label ? label.charAt(0).toUpperCase() + label.slice(1) : "Unidentified item";
    const output: AnalysisOutput = {
      title,
      category,
      description: `${title} photographed in ${input.images.length} photo${input.images.length === 1 ? "" : "s"}. This is a placeholder draft from the offline demo analyzer — no image recognition was performed. Review and describe the item.`,
      brand: null,
      model: null,
      material: null,
      dimensions_if_visible: null,
      condition_assessment: { grade: "unknown", summary: "Condition not assessed (offline demo analyzer). Operation not tested." },
      quantity: Math.max(1, input.hints.quantity),
      is_group: input.hints.quantity > 1,
      field_basis: { brand: "unknown", model: "unknown", material: "unknown", era: "unknown" },
      era_or_age: null,
      visible_identifiers: [],
      identification_evidence: label ? [{ statement: `Operator labeled this item "${label}".`, basis: "inferred" }] : [],
      missing_information: [
        "Confirm brand or maker's mark",
        "Confirm condition",
        ...(category === "Tools & Hardware" || category === "Small Appliances" || category === "Electronics" ? ["Confirm it powers on"] : []),
      ],
      search_terms_for_comparables: label ? [label, `${label} used`] : [],
      special_review_recommended: risky,
      special_review_reason: risky ? "Art and jewelry values can vary widely; ordinary comparables may not be sufficient." : null,
      // The offline analyzer can't see photos, so it never guesses a value.
      value_estimate: null,
    };
    return { output, model: this.model, usage: null };
  }

  async priceItem(input: PriceInput): Promise<AiResult<RawPricingOutput>> {
    const { warnings: _warnings, ...rest } = rulesRecommendation(input.item, input.comparables);
    void _warnings;
    return { output: rest, model: "rules-engine", usage: null };
  }
}
