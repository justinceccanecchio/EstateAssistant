import { z } from "zod";

/* ------------------------------------------------------------------ */
/* Shared enums                                                        */
/* ------------------------------------------------------------------ */

export const CONDITIONS = ["new", "excellent", "good", "fair", "poor", "for_parts", "unknown"] as const;
export const FUNCTIONAL_STATUSES = ["working", "not_working", "untested", "unknown", "not_applicable"] as const;
export const EVIDENCE_QUALITIES = ["strong", "moderate", "weak", "insufficient"] as const;
export const PRICE_TYPES = ["asking", "sold", "unknown"] as const;
export const BASES = ["observed", "inferred", "unknown"] as const;

export const CATEGORIES = [
  "Furniture",
  "Lighting",
  "Kitchen & Dining",
  "Small Appliances",
  "Tools & Hardware",
  "Electronics",
  "Art & Decor",
  "Glassware & Ceramics",
  "Jewelry & Watches",
  "Collectibles",
  "Books & Media",
  "Clothing & Accessories",
  "Linens & Textiles",
  "Outdoor & Garden",
  "Sporting Goods",
  "Toys & Games",
  "Musical Instruments",
  "Household",
  "Other",
] as const;

/* ------------------------------------------------------------------ */
/* AI: item analysis output                                            */
/* Kept free of numeric/string constraints so it is compatible with    */
/* the Anthropic structured-output JSON schema subset. Limits are      */
/* enforced afterwards in normalizeAnalysis().                         */
/* ------------------------------------------------------------------ */

export const AnalysisOutputSchema = z.object({
  title: z.string().describe("Short, plain item name, e.g. 'Brass table lamp with linen shade'. No hype."),
  category: z.enum(CATEGORIES),
  description: z
    .string()
    .describe("2-4 sentence factual description based only on what is visible. Say 'appears' for inferences."),
  brand: z.string().nullable().describe("Only if a maker's mark, logo or label is visible. Otherwise null."),
  model: z.string().nullable().describe("Only if a model name/number is visible. Otherwise null."),
  material: z.string().nullable(),
  dimensions_if_visible: z.string().nullable().describe("Only if a measurement or size label is visible."),
  condition_assessment: z.object({
    grade: z.enum(CONDITIONS),
    summary: z.string().describe("Physical condition from photos only. Never claim the item works."),
  }),
  quantity: z.number().describe("Number of physical pieces sold together as one item/lot."),
  is_group: z.boolean().describe("True when several objects are sold together as one lot."),
  field_basis: z.object({
    brand: z.enum(BASES),
    model: z.enum(BASES),
    material: z.enum(BASES),
    era: z.enum(BASES),
  }),
  era_or_age: z.string().nullable().describe("Only when supported by evidence; otherwise null."),
  visible_identifiers: z.array(
    z.object({
      kind: z.enum(["brand_mark", "model_number", "serial_number", "label", "signature", "pattern_name", "other"]),
      text: z.string().describe("Transcribe exactly what is legible. Use '?' for illegible characters."),
    }),
  ),
  identification_evidence: z.array(
    z.object({
      statement: z.string(),
      basis: z.enum(["observed", "inferred"]),
    }),
  ),
  missing_information: z.array(z.string()).describe("What the operator should check or photograph next."),
  search_terms_for_comparables: z.array(z.string()),
  special_review_recommended: z.boolean(),
  special_review_reason: z.string().nullable(),
  value_estimate: z
    .object({
      low: z.number().nullable(),
      high: z.number().nullable(),
      confidence: z.enum(["low", "medium"]),
      reasoning: z.string(),
    })
    .nullable()
    .optional()
    .describe("Rough estate-sale price range in USD from general knowledge, NOT from specific sales. Null when photos are too limited or the item needs a specialist."),
});
export type AnalysisOutput = z.infer<typeof AnalysisOutputSchema>;

/* ------------------------------------------------------------------ */
/* AI: pricing output                                                  */
/* ------------------------------------------------------------------ */

export const PricingOutputSchema = z.object({
  suggested_low: z.number().nullable(),
  suggested_high: z.number().nullable(),
  suggested_tag_price: z.number().nullable(),
  evidence_quality: z.enum(EVIDENCE_QUALITIES),
  rationale: z.string(),
  relevant_comp_ids: z.array(z.string()),
  excluded_comp_ids: z.array(z.string()),
  important_differences: z.array(z.string()),
  missing_information: z.array(z.string()),
  specialist_review_recommended: z.boolean(),
});
/** Pricing output after server-side guardrails; warnings are computed deterministically. */
export type PricingOutput = z.infer<typeof PricingOutputSchema> & { warnings: string[] };

/* ------------------------------------------------------------------ */
/* Request bodies (server-side validation of all client input)         */
/* ------------------------------------------------------------------ */

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

const optionalDate = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use YYYY-MM-DD");

export const CreateSaleSchema = z
  .object({
    name: z.string().trim().min(1, "Give the sale a name").max(120),
    address: optionalText(200),
    city: optionalText(80),
    state: optionalText(40),
    zip: optionalText(12),
    start_date: optionalDate,
    end_date: optionalDate,
    notes: optionalText(4000),
    mode: z.enum(["full", "walkthrough"]).optional(),
    client_name: optionalText(160),
  })
  .refine((s) => !s.start_date || !s.end_date || s.end_date >= s.start_date, {
    message: "End date must be on or after the start date",
    path: ["end_date"],
  });
export type CreateSaleInput = z.infer<typeof CreateSaleSchema>;

/**
 * Partial sale update. Omitted fields stay undefined (unchanged); an empty
 * string or null explicitly clears an optional field. Date order is checked
 * by the caller against the merged saved values.
 */
const patchText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v === undefined ? undefined : v ? v : null));
const patchDate = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? undefined : v ? v : null))
  .refine((v) => v == null || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use YYYY-MM-DD");

export const FeeSchema = z.object({ label: z.string().trim().min(1, "Name the fee").max(80), amount: z.number().min(0).max(1_000_000) });
const share = z.number().min(0).max(1);
export const AssumptionsSchema = z
  .object({
    sell_through: z.record(z.string().max(80), share).optional(),
    day_shares: z.array(share).min(1).max(7).optional(),
    day_discounts: z.array(share).min(1).max(7).optional(),
    sell_through_band: z.number().min(0).max(0.5).optional(),
  })
  .refine((a) => !a.day_shares || !a.day_discounts || a.day_shares.length === a.day_discounts.length, { message: "Each sale day needs a share and a discount", path: ["day_discounts"] });

export const UpdateSaleSchema = z.object({
  name: z.string().trim().min(1, "Give the sale a name").max(120).optional(),
  address: patchText(200),
  city: patchText(80),
  state: patchText(40),
  zip: patchText(12),
  start_date: patchDate,
  end_date: patchDate,
  notes: patchText(4000),
  status: z.enum(["active", "completed", "archived"]).optional(),
  mode: z.enum(["full", "walkthrough"]).optional(),
  client_name: patchText(160),
  commission_pct: z.number().min(0).max(100).nullable().optional(),
  fees: z.array(FeeSchema).max(20).optional(),
  assumptions: AssumptionsSchema.nullable().optional(),
  report_settings: z
    .object({ intro: z.string().max(3000).optional(), methodology: z.string().max(3000).optional(), highlight_item_ids: z.array(z.string().max(100)).max(30).optional() })
    .nullable()
    .optional(),
  room_assignments: z.record(z.string().max(100), z.string().max(100)).optional(),
});

/** Drop undefined keys so a partial update never erases omitted fields. */
export function definedOnly<T extends Record<string, unknown>>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export const CreateItemSchema = z.object({
  client_request_id: z.string().trim().min(8).max(100),
  quick_label: optionalText(120),
  operator_notes: optionalText(4000),
  quantity: z.coerce.number().int().min(1).max(10000).optional(),
  location: optionalText(80),
});

const money = z.coerce.number().min(0).max(10_000_000);
const nullableMoney = z.preprocess((v) => (v === "" || v === undefined ? null : v), money.nullable());

export const UpdateItemSchema = z
  .object({
    title: z.string().trim().max(200).nullable(),
    category: z.string().trim().max(80).nullable(),
    description: z.string().trim().max(5000).nullable(),
    brand: z.string().trim().max(120).nullable(),
    model: z.string().trim().max(120).nullable(),
    material: z.string().trim().max(120).nullable(),
    dimensions: z.string().trim().max(200).nullable(),
    condition: z.enum(CONDITIONS),
    condition_notes: z.string().trim().max(1000).nullable(),
    functional_status: z.enum(FUNCTIONAL_STATUSES),
    quantity: z.coerce.number().int().min(1).max(10000),
    represents_count: z.coerce.number().int().min(1).max(100000),
    is_group: z.boolean(),
    operator_notes: z.string().trim().max(4000).nullable(),
    quick_label: z.string().trim().max(120).nullable(),
    location: z.string().trim().max(80).nullable(),
    /** Operator's price before approval (kept per item; not an approval). */
    draft_price: nullableMoney,
    /** Remaining unresolved checks (removing one marks it resolved). */
    missing_information: z.array(z.string().trim().min(1).max(300)).max(20),
    approved_price: nullableMoney,
  })
  .partial();
export type UpdateItemInput = z.infer<typeof UpdateItemSchema>;

export const ComparableInputSchema = z.object({
  source_name: z.string().trim().min(1, "Where did you find it?").max(80),
  title: z.string().trim().min(1, "Add a short listing title").max(300),
  url: z
    .string()
    .trim()
    .max(2000)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null)),
  // Must be chosen explicitly — a listing is never assumed to be a sale.
  price_type: z.enum(["sold", "asking"], { message: "Choose whether this is a sold price or an asking price" }),
  price: money,
  shipping: nullableMoney.optional(),
  buyer_premium: nullableMoney.optional(),
  location: optionalText(120),
  sale_date: optionalDate,
  condition: optionalText(120),
  notes: optionalText(2000),
});
export type ComparableInput = z.infer<typeof ComparableInputSchema>;

/** Selection/classification for any comparable; full correction for manual ones (checked in the service). */
export const UpdateComparableSchema = z.object({
  included: z.boolean().optional(),
  verified: z.boolean().optional(),
  price: money.optional(),
  price_type: z.enum(PRICE_TYPES).optional(),
  source_name: z.string().trim().min(1).max(80).optional(),
  title: z.string().trim().min(1).max(300).optional(),
  url: z.string().trim().max(2000).nullable().optional(),
  shipping: nullableMoney.optional(),
  buyer_premium: nullableMoney.optional(),
  location: patchText(120),
  sale_date: patchDate,
  condition: patchText(120),
  notes: patchText(2000),
});

export const ApproveItemSchema = z.object({
  approved_price: money,
  /** Ids of approval checks the operator explicitly acknowledged (see lib/approval.ts). */
  acknowledged: z.array(z.string().max(40)).max(10).default([]),
});

export const AnalysisPhotosSchema = z.object({
  photo_ids: z.array(z.string()).max(24),
});

export const PhotoOrderSchema = z.object({
  order: z.array(z.string()).max(50).optional(),
  primary_photo_id: z.string().optional(),
});
