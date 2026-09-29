/**
 * Domain types. Field names intentionally mirror the database columns
 * (snake_case) so the Supabase and local repositories share one shape.
 */

export type ItemStatus =
  | "draft" // created, photos may be attached, analysis not started
  | "analyzing" // AI analysis queued or running
  | "needs_review" // AI draft exists, operator attention needed
  | "ready" // AI draft + supported price suggestion, ready to approve
  | "approved" // operator approved final values
  | "error"; // analysis failed – photos and item are saved, retry available

export type AiStatus = "idle" | "queued" | "running" | "succeeded" | "failed";
/** Which step of the analysis pipeline is running (for status display). */
export type AiStage = "queued" | "reading_photos" | "finding_comparables" | "pricing";

export type Condition = "new" | "excellent" | "good" | "fair" | "poor" | "for_parts" | "unknown";
export type FunctionalStatus = "working" | "not_working" | "untested" | "unknown" | "not_applicable";
export type EvidenceQuality = "strong" | "moderate" | "weak" | "insufficient";
export type Basis = "observed" | "inferred" | "unknown";
export type FieldSource = "ai" | "ai_accepted" | "operator";

export type PriceType = "asking" | "sold" | "unknown";
export type ComparableSourceType = "manual" | "ebay" | "web_search" | "demo_fixture";

export interface WorkspaceSettings {
  /** Number of upcoming AI analyses to fail on purpose (for demos/tests of failure handling). */
  simulate_ai_failures?: number;
}

export interface Workspace {
  id: string;
  name: string;
  settings: WorkspaceSettings;
  created_at: string;
}

export interface Sale {
  id: string;
  workspace_id: string;
  name: string;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  start_date: string | null; // YYYY-MM-DD
  end_date: string | null;
  notes: string | null;
  status: "active" | "completed" | "archived";
  is_demo: boolean;
  next_item_number: number;
  created_at: string;
  updated_at: string;
}

export interface EvidenceStatement {
  statement: string;
  basis: Exclude<Basis, "unknown">;
}

export interface VisibleIdentifier {
  kind: "brand_mark" | "model_number" | "serial_number" | "label" | "signature" | "pattern_name" | "other";
  text: string;
}

export interface Item {
  id: string;
  sale_id: string;
  workspace_id: string;
  item_number: number;
  client_request_id: string | null;
  status: ItemStatus;
  ai_status: AiStatus;
  ai_error: string | null;
  current_analysis_run_id: string | null;
  analysis_started_at: string | null;
  ai_completed_at: string | null;
  ai_stage: AiStage | null;
  /** Photos the operator chose for AI analysis (null = first photos in order, up to the limit). */
  analysis_photo_ids: string[] | null;
  /** Photos actually sent in the last successful analysis. */
  analyzed_photo_ids: string[];

  quick_label: string | null; // optional hint typed at capture time
  title: string | null;
  category: string | null;
  description: string | null;
  brand: string | null;
  model: string | null;
  material: string | null;
  dimensions: string | null;
  condition: Condition;
  condition_notes: string | null;
  functional_status: FunctionalStatus;
  quantity: number;
  is_group: boolean;
  /** Optional room / area in the house, for finding the physical item. */
  location: string | null;
  operator_notes: string | null;
  ai_notes: string | null;

  identification_evidence: EvidenceStatement[];
  visible_identifiers: VisibleIdentifier[];
  missing_information: string[];
  search_terms: string[];
  field_basis: Record<string, Basis>;
  field_sources: Record<string, FieldSource>;
  specialist_review: boolean;
  specialist_review_reason: string | null;

  /** Snapshot of the most recent successful AI draft (never edited by operator). */
  ai_draft: AnalysisOutput | null;

  suggested_low: number | null;
  suggested_high: number | null;
  suggested_tag_price: number | null;
  evidence_quality: EvidenceQuality | null;
  pricing_rationale: string | null;
  pricing_warnings: string[];
  latest_pricing_run_id: string | null;
  /** Fingerprint of the pricing inputs when the latest suggestion was made (for staleness). */
  pricing_fingerprint: string | null;
  /** Snapshot of the pricing inputs behind the latest suggestion, used to explain what changed. */
  pricing_inputs: PricingInputs | null;

  /** Operator-entered price not yet approved (kept across navigation, never overwritten by suggestions). */
  draft_price: number | null;
  approved_price: number | null;
  approved_at: string | null;
  /** AI tag price at the moment of approval, for AI-vs-operator comparison. */
  ai_price_at_approval: number | null;
  price_changed_by_operator: boolean | null;
  /** How the approval was made (acknowledged checks, price basis, snapshot of approved content). */
  approval_record: ApprovalRecord | null;
  edit_count: number;

  primary_photo_id: string | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface ItemPhoto {
  id: string;
  item_id: string;
  sale_id: string;
  storage_path: string;
  thumb_path: string | null;
  content_type: string;
  width: number | null;
  height: number | null;
  size_bytes: number | null;
  position: number;
  original_filename: string | null;
  /** Client-generated id so a retried upload never creates a duplicate. */
  client_upload_id: string | null;
  created_at: string;
}

export interface PricingInputs {
  item: Record<string, string | number | boolean | null>;
  comparables: { id: string; ref: number; price: number | null; price_type: PriceType; currency: string; included: boolean; shipping: number | null; buyer_premium: number | null; title: string }[];
}

export interface ApprovalRecord {
  approved_at: string;
  price: number;
  /** "suggestion" when the approved price equals a current suggestion; otherwise operator-set. */
  price_basis: "suggestion" | "operator";
  suggestion_outdated: boolean;
  acknowledged: string[];
  pricing_run_id: string | null;
  snapshot: {
    title: string | null;
    description: string | null;
    condition: Condition;
    functional_status: FunctionalStatus;
    quantity: number;
    used_comparable_ids: string[];
  };
}

export interface Comparable {
  id: string;
  item_id: string;
  /** Stable per-item reference number shown as C1, C2… */
  ref_number: number;
  source_name: string; // e.g. "eBay", "Facebook Marketplace", "Local auction"
  source_type: ComparableSourceType;
  retrieval_method: string; // "manual_entry" | "ebay_browse_api" | "web_search:tavily" | "demo_fixture"
  title: string;
  url: string | null;
  image_url: string | null;
  price_type: PriceType; // asking vs sold is never mixed
  price: number | null;
  currency: string;
  shipping: number | null;
  buyer_premium: number | null;
  location: string | null;
  sale_date: string | null;
  condition: string | null;
  notes: string | null;
  verified: boolean; // operator confirmed the record matches the source
  match_score: number | null; // provider relevance (0-1) when available
  included: boolean; // operator's selection for pricing
  external_id: string | null;
  created_at: string;
}

export interface AnalysisRun {
  id: string;
  item_id: string;
  operation: "item_analysis";
  provider: string;
  model: string;
  prompt_version: string;
  status: "running" | "succeeded" | "failed";
  input_summary: Record<string, unknown>;
  output: AnalysisOutput | null;
  error: string | null;
  error_code: string | null;
  latency_ms: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  estimated_cost_usd: number | null;
  started_at: string;
  completed_at: string | null;
}

export interface PricingRun {
  id: string;
  item_id: string;
  provider: string; // "anthropic" | "rules" (deterministic) | "mock"
  model: string | null;
  prompt_version: string;
  status: "succeeded" | "failed";
  comparable_ids: string[];
  input_fingerprint: string | null;
  /** Copy of the comparables as they were when this recommendation was made. */
  evidence: EvidenceSnapshot[];
  output: PricingOutput | null;
  error: string | null;
  latency_ms: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  estimated_cost_usd: number | null;
  created_at: string;
}

export interface EvidenceSnapshot {
  id: string;
  ref: number;
  source_name: string;
  source_type: ComparableSourceType;
  title: string;
  url: string | null;
  price_type: PriceType;
  price: number | null;
  currency: string;
  shipping: number | null;
  buyer_premium: number | null;
  condition: string | null;
  selected: boolean;
  used: boolean;
  excluded_reason: string | null;
}

export interface ItemRevision {
  id: string;
  item_id: string;
  field: string;
  old_value: unknown;
  new_value: unknown;
  source: FieldSource | "system";
  created_at: string;
}

export interface ActivityEntry {
  id: string;
  workspace_id: string;
  sale_id: string | null;
  item_id: string | null;
  type: string;
  message: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface ExportRecord {
  id: string;
  sale_id: string;
  type: "csv" | "report_pdf" | "report_print" | "tags" | "evidence_report";
  /** For print exports: this records that printing was requested, not that it completed. */
  item_count: number;
  created_at: string;
}

// Re-exported from the schema module so types stay in one place.
import type { AnalysisOutput, PricingOutput } from "./schemas";
export type { AnalysisOutput, PricingOutput };
