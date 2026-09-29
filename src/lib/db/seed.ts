import { DEFAULT_WORKSPACE_ID } from "../auth/constants";
import { evidenceSnapshot } from "../pricing/engine";
import { currentFingerprint, pricingInputs } from "../pricing/fingerprint";
import type { AnalysisOutput, ApprovalRecord, Comparable, Item, PricingOutput } from "../types";
import type { NewComparable, Repository } from "./repository";

/**
 * Demo sale. Everything here is labeled DEMO: photos are illustrations and
 * comparables are fixtures (source_type "demo_fixture"), never presented as
 * real market evidence.
 */
type DemoComp = Pick<Comparable, "title" | "price_type" | "price" | "condition"> & Partial<Pick<Comparable, "shipping" | "location" | "sale_date" | "notes">>;

interface DemoItem {
  label: string;
  location: string;
  photos: string[];
  analysis: AnalysisOutput;
  functional_status?: Item["functional_status"];
  operator_notes?: string;
  comps: DemoComp[];
  pricing: Omit<PricingOutput, "relevant_comp_ids" | "excluded_comp_ids"> | null;
  approved_price?: number;
  status: Item["status"];
}

const basis = (b: AnalysisOutput["field_basis"]["brand"], m = b, mat: AnalysisOutput["field_basis"]["brand"] = "inferred", era: AnalysisOutput["field_basis"]["brand"] = "unknown") => ({
  brand: b,
  model: m,
  material: mat,
  era,
});

const DEMO_ITEMS: DemoItem[] = [
  {
    label: "cordless drill",
    location: "Garage",
    photos: ["drill-1", "drill-2"],
    status: "approved",
    functional_status: "working",
    operator_notes: "Tested — charges and runs. One battery, charger included.",
    analysis: {
      title: "DeWalt 20V cordless drill with battery",
      category: "Tools & Hardware",
      description:
        "Yellow and black 20V cordless drill/driver with one battery pack attached. Label appears to read 'DCD771'. Light scuffing on the housing consistent with use.",
      brand: "DeWalt",
      model: "DCD771",
      material: "Plastic housing",
      dimensions_if_visible: null,
      condition_assessment: { grade: "good", summary: "Physical condition appears good with light scuffs; operation not tested." },
      quantity: 1,
      is_group: false,
      field_basis: basis("observed", "observed"),
      era_or_age: null,
      visible_identifiers: [
        { kind: "brand_mark", text: "DEWALT" },
        { kind: "model_number", text: "DCD771" },
      ],
      identification_evidence: [
        { statement: "Label appears to read 'MODEL DCD771' and '20V MAX'.", basis: "observed" },
        { statement: "Yellow/black color scheme is consistent with the DeWalt brand.", basis: "inferred" },
      ],
      missing_information: ["Confirm the battery holds a charge", "Is a charger included?"],
      search_terms_for_comparables: ["DeWalt DCD771 drill", "DeWalt 20V drill with battery"],
      special_review_recommended: false,
      special_review_reason: null,
    },
    comps: [
      { title: "DEMO: DeWalt DCD771 20V drill + 1 battery", price_type: "sold", price: 62, condition: "Used", shipping: 12 },
      { title: "DEMO: DeWalt 20V drill/driver, tool + battery", price_type: "sold", price: 55, condition: "Used" },
      { title: "DEMO: DeWalt DCD771C2 kit, 2 batteries, charger, bag", price_type: "asking", price: 99, condition: "Used", notes: "Includes more accessories" },
    ],
    pricing: {
      suggested_low: 35,
      suggested_high: 50,
      suggested_tag_price: 45,
      evidence_quality: "moderate",
      rationale:
        "Two demo sold records at $55–$62 for the same model with one battery. The asking-price kit includes a second battery and charger, so it was weighted lightly.",
      important_differences: ["Only one battery", "Asking-price comparable includes charger and bag"],
      missing_information: ["Battery health"],
      specialist_review_recommended: false,
      warnings: ["Demo data only — these comparables are not real market evidence."],
    },
    approved_price: 45,
  },
  {
    label: "brass lamp",
    location: "Living room",
    photos: ["lamp-1", "lamp-2"],
    status: "approved",
    functional_status: "untested",
    analysis: {
      title: "Brass table lamp with linen shade",
      category: "Lighting",
      description: "Brass-toned table lamp with a gourd-shaped base and a tapered linen-look shade. Visible tarnish and small wear marks on the base.",
      brand: null,
      model: null,
      material: "Brass or brass-plated metal (appears)",
      dimensions_if_visible: null,
      condition_assessment: { grade: "fair", summary: "Tarnish and wear on base; shade appears clean. Operation not tested." },
      quantity: 1,
      is_group: false,
      field_basis: basis("unknown", "unknown", "inferred"),
      era_or_age: null,
      visible_identifiers: [],
      identification_evidence: [{ statement: "Metal finish and color suggest brass or brass plating.", basis: "inferred" }],
      missing_information: ["Check for a maker's label under the base", "Confirm the lamp works", "Measure height"],
      search_terms_for_comparables: ["brass gourd table lamp", "vintage brass table lamp linen shade"],
      special_review_recommended: false,
      special_review_reason: null,
    },
    comps: [
      { title: "DEMO: Brass gourd table lamp w/ shade", price_type: "asking", price: 65, condition: "Used" },
      { title: "DEMO: Vintage brass lamp", price_type: "sold", price: 42, condition: "Used", shipping: 18 },
    ],
    pricing: {
      suggested_low: 25,
      suggested_high: 40,
      suggested_tag_price: 35,
      evidence_quality: "moderate",
      rationale: "One demo sold record at $42 (plus shipping) and one asking price at $65. Tarnish and untested wiring justify the lower half.",
      important_differences: ["Visible tarnish", "Maker unknown"],
      missing_information: ["Working status"],
      specialist_review_recommended: false,
      warnings: ["Demo data only — these comparables are not real market evidence.", "1 comparable lists shipping separately; prices shown exclude shipping."],
    },
    approved_price: 30,
  },
  {
    label: "stand mixer",
    location: "Kitchen",
    photos: ["mixer-1", "mixer-2", "mixer-3"],
    status: "ready",
    analysis: {
      title: "KitchenAid tilt-head stand mixer, red",
      category: "Small Appliances",
      description:
        "Red tilt-head stand mixer with stainless bowl, flat beater and dough hook. Rating label appears to read 'KitchenAid' with model 'K45SS' (partly legible).",
      brand: "KitchenAid",
      model: "K45SS (partly legible)",
      material: "Metal body, stainless bowl",
      dimensions_if_visible: null,
      condition_assessment: { grade: "good", summary: "Physical condition appears good; paint intact in photos. Operation not tested." },
      quantity: 1,
      is_group: false,
      field_basis: basis("observed", "observed", "inferred"),
      era_or_age: null,
      visible_identifiers: [
        { kind: "brand_mark", text: "KitchenAid" },
        { kind: "model_number", text: "K45SS (?)" },
      ],
      identification_evidence: [
        { statement: "Label appears to read 'KitchenAid'.", basis: "observed" },
        { statement: "Model text appears to read 'K45SS'; last character is unclear.", basis: "observed" },
      ],
      missing_information: ["Confirm it runs at all speeds", "Check for a whisk attachment"],
      search_terms_for_comparables: ["KitchenAid K45SS mixer", "KitchenAid classic stand mixer red"],
      special_review_recommended: false,
      special_review_reason: null,
    },
    comps: [
      { title: "DEMO: KitchenAid K45SS Classic mixer", price_type: "sold", price: 140, condition: "Used" },
      { title: "DEMO: KitchenAid Classic 4.5qt tilt-head", price_type: "sold", price: 165, condition: "Used, with attachments" },
      { title: "DEMO: KitchenAid stand mixer red", price_type: "asking", price: 180, condition: "Used" },
    ],
    pricing: {
      suggested_low: 100,
      suggested_high: 150,
      suggested_tag_price: 120,
      evidence_quality: "moderate",
      rationale: "Two demo sold records ($140–$165) for the same model family and one asking price at $180. Untested operation and a missing whisk support a mid-range estate-sale tag.",
      important_differences: ["Whisk attachment not shown", "Operation not tested"],
      missing_information: ["Working status"],
      specialist_review_recommended: false,
      warnings: ["Demo data only — these comparables are not real market evidence.", "Operation not tested."],
    },
  },
  {
    label: "dining chairs",
    location: "Dining room",
    photos: ["chairs-1", "chairs-2"],
    status: "needs_review",
    analysis: {
      title: "Set of six oak ladder-back dining chairs",
      category: "Furniture",
      description: "Six matching ladder-back dining chairs in a medium oak-tone finish with solid seats. One seat edge shows scratches.",
      brand: null,
      model: null,
      material: "Wood, appears to be oak",
      dimensions_if_visible: null,
      condition_assessment: { grade: "good", summary: "Sturdy appearance; light scratches on one seat. Joints not inspected." },
      quantity: 6,
      is_group: true,
      field_basis: basis("unknown", "unknown", "inferred"),
      era_or_age: null,
      visible_identifiers: [],
      identification_evidence: [
        { statement: "Six chairs of matching design are shown (three per photo).", basis: "observed" },
        { statement: "Grain pattern suggests oak.", basis: "inferred" },
      ],
      missing_information: ["Photograph all six chairs together", "Check joints for wobble", "Look for a maker's stamp under a seat"],
      search_terms_for_comparables: ["set of 6 oak ladder back chairs", "oak ladderback dining chairs"],
      special_review_recommended: false,
      special_review_reason: null,
    },
    comps: [{ title: "DEMO: 4 oak ladder-back chairs", price_type: "asking", price: 160, condition: "Used", location: "Local pickup" }],
    pricing: {
      suggested_low: 120,
      suggested_high: 180,
      suggested_tag_price: 150,
      evidence_quality: "weak",
      rationale: "Only one demo asking price, for a set of four. Scaled cautiously for six chairs; more comparables are needed.",
      important_differences: ["Comparable is a set of 4, this is a set of 6"],
      missing_information: ["Sold prices for similar sets"],
      specialist_review_recommended: false,
      warnings: [
        "No verified sold prices found — based on asking prices only.",
        "Demo data only — these comparables are not real market evidence.",
        "Grouped item (6 pieces) — check that comparables are for a similar quantity.",
      ],
    },
  },
  {
    label: "side table",
    location: "Living room",
    photos: ["table-1", "table-2"],
    status: "needs_review",
    analysis: {
      title: "Mid-century style side table with drawer",
      category: "Furniture",
      description: "Small walnut-tone side table with one drawer and tapered, splayed legs. No maker's mark visible on the drawer underside.",
      brand: null,
      model: null,
      material: "Wood, possibly walnut veneer",
      dimensions_if_visible: null,
      condition_assessment: { grade: "good", summary: "Finish appears intact in photos." },
      quantity: 1,
      is_group: false,
      field_basis: basis("unknown", "unknown", "inferred", "inferred"),
      era_or_age: "Mid-century style; could be vintage or a later reproduction",
      visible_identifiers: [],
      identification_evidence: [
        { statement: "No maker's mark visible on drawer underside.", basis: "observed" },
        { statement: "Tapered splayed legs are typical of mid-century modern styling.", basis: "inferred" },
      ],
      missing_information: ["Check the back and inside of the drawer for labels", "Photograph the joinery of the drawer"],
      search_terms_for_comparables: ["mid century walnut side table drawer", "tapered leg end table walnut"],
      special_review_recommended: true,
      special_review_reason: "Authentic mid-century pieces can sell for much more than reproductions; age and maker are unconfirmed.",
    },
    comps: [],
    pricing: null,
  },
  {
    label: "ceramic serving set",
    location: "Kitchen",
    photos: ["ceramics-1"],
    status: "approved",
    functional_status: "not_applicable",
    analysis: {
      title: "Floral ceramic serving set, 12 pieces",
      category: "Glassware & Ceramics",
      description: "Twelve-piece set of white ceramic serving ware with a pink and green floral transfer pattern: platters, bowls and a pitcher.",
      brand: null,
      model: null,
      material: "Ceramic",
      dimensions_if_visible: null,
      condition_assessment: { grade: "good", summary: "No chips visible in photos; undersides not shown." },
      quantity: 12,
      is_group: true,
      field_basis: basis("unknown", "unknown", "observed"),
      era_or_age: null,
      visible_identifiers: [],
      identification_evidence: [{ statement: "Floral transfer pattern visible on all pieces.", basis: "observed" }],
      missing_information: ["Photograph a backstamp to identify the maker and pattern", "Check rims for chips"],
      search_terms_for_comparables: ["floral ceramic serving set", "pink floral transferware serving pieces"],
      special_review_recommended: false,
      special_review_reason: null,
    },
    comps: [
      { title: "DEMO: Floral serving pieces lot (10)", price_type: "sold", price: 38, condition: "Used" },
      { title: "DEMO: Pink transferware platter + bowls", price_type: "asking", price: 45, condition: "Used" },
    ],
    pricing: {
      suggested_low: 20,
      suggested_high: 30,
      suggested_tag_price: 25,
      evidence_quality: "moderate",
      rationale: "One demo sold lot at $38 and one asking price at $45. Maker unknown, so priced as a general decorative set.",
      important_differences: ["Maker and pattern not identified"],
      missing_information: ["Backstamp"],
      specialist_review_recommended: false,
      warnings: ["Demo data only — these comparables are not real market evidence.", "Grouped item (12 pieces) — check that comparables are for a similar quantity."],
    },
    approved_price: 25,
  },
  {
    label: "landscape painting",
    location: "Hallway",
    photos: ["painting-1", "painting-2"],
    status: "needs_review",
    analysis: {
      title: "Framed landscape oil painting, signed",
      category: "Art & Decor",
      description: "Landscape painting of rolling green hills under a pale sky, in a wooden frame. Signature in the lower right is partly legible ('J. M??').",
      brand: null,
      model: null,
      material: "Appears to be oil on canvas or board",
      dimensions_if_visible: null,
      condition_assessment: { grade: "unknown", summary: "Surface condition can't be judged from these photos." },
      quantity: 1,
      is_group: false,
      field_basis: basis("unknown", "unknown", "inferred"),
      era_or_age: null,
      visible_identifiers: [
        { kind: "signature", text: "J. M??" },
        { kind: "label", text: "...Framing Co." },
      ],
      identification_evidence: [
        { statement: "Signature in the lower right appears to read 'J. M??'.", basis: "observed" },
        { statement: "Visible texture suggests oil paint, not a print.", basis: "inferred" },
      ],
      missing_information: ["Close-up photo of the signature", "Photograph the back of the canvas", "Measure the frame"],
      search_terms_for_comparables: ["signed landscape oil painting framed"],
      special_review_recommended: true,
      special_review_reason: "Original signed artwork can vary widely in value; an art specialist should confirm the artist.",
    },
    comps: [],
    pricing: null,
  },
  {
    label: "kitchen utensils box lot",
    location: "Kitchen",
    photos: ["utensils-1"],
    status: "draft",
    analysis: null as unknown as AnalysisOutput,
    comps: [],
    pricing: null,
  },
];

export async function seedDemoSale(repo: Repository, workspaceId = DEFAULT_WORKSPACE_ID) {
  const start = new Date(Date.now() + 11 * 86400000);
  const end = new Date(start.getTime() + 2 * 86400000);
  const sale = await repo.createSale({
    workspace_id: workspaceId,
    name: "Maple Street Estate Sale",
    address: "418 Maple Street",
    city: "Springfield",
    state: "IL",
    zip: "62704",
    start_date: start.toISOString().slice(0, 10),
    end_date: end.toISOString().slice(0, 10),
    notes: "DEMO DATA — sample sale for exploring EstateAssistant. Photos are illustrations and comparables are fixtures, not real market evidence.",
    is_demo: true,
  });

  const t0 = Date.now() - 3 * 3600_000;
  for (const [index, d] of DEMO_ITEMS.entries()) {
    const { item } = await repo.createItem({
      sale_id: sale.id,
      workspace_id: workspaceId,
      client_request_id: `demo-${sale.id}-${index}`,
      quick_label: d.label,
      is_demo: true,
      location: d.location,
    });
    const photoIds: string[] = [];
    for (const p of d.photos) {
      const { photo } = await repo.addPhoto({
        item_id: item.id,
        sale_id: sale.id,
        storage_path: `demo/${p}.svg`,
        thumb_path: null,
        content_type: "image/svg+xml",
        width: 800,
        height: 600,
        size_bytes: null,
        original_filename: `${p}.svg`,
      }, 24);
      photoIds.push(photo.id);
    }
    if (!d.analysis) {
      await repo.logActivity({ workspace_id: workspaceId, sale_id: sale.id, item_id: item.id, type: "item_created", message: "Demo item created (not yet analyzed)", metadata: {} });
      continue;
    }
    const a = d.analysis;
    const aiDone = new Date(t0 + index * 600_000).toISOString();
    await repo.insertAnalysisRun({
      item_id: item.id,
      operation: "item_analysis",
      provider: "demo_fixture",
      model: "demo-fixture",
      prompt_version: "demo",
      status: "succeeded",
      input_summary: { photo_count: d.photos.length, demo: true },
      output: a,
      error: null,
      error_code: null,
      latency_ms: null,
      input_tokens: null,
      output_tokens: null,
      estimated_cost_usd: null,
      started_at: aiDone,
      completed_at: aiDone,
    });

    const comps: NewComparable[] = d.comps.map((c) => ({
      item_id: item.id,
      source_name: "Demo fixture",
      source_type: "demo_fixture",
      retrieval_method: "demo_fixture",
      title: c.title,
      url: null,
      image_url: null,
      price_type: c.price_type,
      price: c.price,
      currency: "USD",
      shipping: c.shipping ?? null,
      buyer_premium: null,
      location: c.location ?? null,
      sale_date: null,
      condition: c.condition,
      notes: c.notes ?? "Demo fixture — not a real listing.",
      verified: false,
      match_score: null,
      included: true,
      external_id: null,
    }));
    const created = await repo.addComparables(comps);

    const approved = d.status === "approved" && d.approved_price != null;
    const aiSource = approved ? "ai_accepted" : "ai";
    await repo.updateItem(item.id, {
      status: d.status,
      ai_status: "succeeded",
      ai_completed_at: aiDone,
      title: a.title,
      category: a.category,
      description: a.description,
      brand: a.brand,
      model: a.model,
      material: a.material,
      dimensions: a.dimensions_if_visible,
      condition: a.condition_assessment.grade,
      condition_notes: a.condition_assessment.summary,
      functional_status: d.functional_status ?? "unknown",
      quantity: a.quantity,
      is_group: a.is_group,
      operator_notes: d.operator_notes ?? null,
      ai_notes: a.era_or_age ? `Era/age (${a.field_basis.era}): ${a.era_or_age}` : null,
      identification_evidence: a.identification_evidence,
      visible_identifiers: a.visible_identifiers,
      missing_information: a.missing_information,
      search_terms: a.search_terms_for_comparables,
      field_basis: a.field_basis,
      field_sources: Object.fromEntries(
        ["title", "category", "description", "brand", "model", "material", "dimensions", "condition", "condition_notes", "quantity", "is_group"].map((f) => [f, aiSource]),
      ),
      specialist_review: a.special_review_recommended,
      specialist_review_reason: a.special_review_reason,
      ai_draft: a,
      suggested_low: d.pricing?.suggested_low ?? null,
      suggested_high: d.pricing?.suggested_high ?? null,
      suggested_tag_price: d.pricing?.suggested_tag_price ?? null,
      evidence_quality: d.pricing?.evidence_quality ?? "insufficient",
      pricing_rationale: d.pricing?.rationale ?? "More comparable information is needed before a supported price recommendation can be made.",
      pricing_warnings: d.pricing?.warnings ?? ["No usable comparable prices yet."],
      approved_price: approved ? d.approved_price! : null,
      approved_at: approved ? new Date(t0 + index * 600_000 + 25 * 60_000).toISOString() : null,
      ai_price_at_approval: approved ? (d.pricing?.suggested_tag_price ?? null) : null,
      price_changed_by_operator: approved && d.pricing ? d.approved_price !== d.pricing.suggested_tag_price : null,
      edit_count: approved && d.pricing && d.approved_price !== d.pricing.suggested_tag_price ? 1 : 0,
    });

    // Record the demo recommendation with the same freshness data real runs get.
    const seeded = (await repo.getItem(item.id))!;
    const fp = currentFingerprint(seeded, created);
    const output = d.pricing
      ? { ...d.pricing, relevant_comp_ids: created.map((c) => c.id), excluded_comp_ids: [] }
      : { suggested_low: null, suggested_high: null, suggested_tag_price: null, evidence_quality: "insufficient" as const, rationale: seeded.pricing_rationale ?? "", relevant_comp_ids: [], excluded_comp_ids: [], important_differences: [], missing_information: seeded.missing_information, specialist_review_recommended: seeded.specialist_review, warnings: seeded.pricing_warnings };
    const run = await repo.insertPricingRun({
      item_id: item.id,
      provider: "demo_fixture",
      model: null,
      prompt_version: "demo",
      status: "succeeded",
      comparable_ids: created.map((c) => c.id),
      input_fingerprint: fp,
      evidence: evidenceSnapshot(created, output),
      output,
      error: null,
      latency_ms: null,
      input_tokens: null,
      output_tokens: null,
      estimated_cost_usd: null,
    });
    const approval: ApprovalRecord | null =
      approved && d.approved_price != null
        ? {
            approved_at: seeded.approved_at!,
            price: d.approved_price,
            price_basis: d.pricing && d.approved_price === d.pricing.suggested_tag_price ? "suggestion" : "operator",
            suggestion_outdated: false,
            acknowledged: seeded.missing_information.length ? ["missing_info"] : [],
            pricing_run_id: run.id,
            snapshot: {
              title: seeded.title,
              description: seeded.description,
              condition: seeded.condition,
              functional_status: seeded.functional_status,
              quantity: seeded.quantity,
              used_comparable_ids: created.map((c) => c.id),
            },
          }
        : null;
    await repo.updateItem(item.id, {
      latest_pricing_run_id: run.id,
      pricing_fingerprint: fp,
      pricing_inputs: pricingInputs(seeded, created),
      approval_record: approval,
      analyzed_photo_ids: photoIds,
    });
    await repo.logActivity({
      workspace_id: workspaceId,
      sale_id: sale.id,
      item_id: item.id,
      type: "analysis_completed",
      message: `Demo analysis loaded: "${a.title}"`,
      metadata: { demo: true },
    });
    if (approved) {
      await repo.logActivity({
        workspace_id: workspaceId,
        sale_id: sale.id,
        item_id: item.id,
        type: "item_approved",
        message: `Demo item approved at $${d.approved_price}`,
        metadata: { demo: true },
      });
    }
  }
  return sale;
}

/** Local demo mode: make sure the demo company exists (used by the demo sign-in). */
export async function ensureDemoCompany() {
  const { getRepo } = await import(".");
  const { isDemoMode } = await import("../env");
  if (!isDemoMode()) return;
  const { seedDemoCompany } = await import("./seed-company");
  await seedDemoCompany(await getRepo());
}
