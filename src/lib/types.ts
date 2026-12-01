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
/** company_history = a sold record from this company's own earlier sales. */
export type ComparableSourceType = "manual" | "ebay" | "web_search" | "demo_fixture" | "company_history";

export interface Fee {
  label: string;
  amount: number;
}

/**
 * Sell-through and discount assumptions used for estimates. These are the
 * company's own assumptions (editable), never presented as market facts.
 */
export interface EstimateAssumptions {
  /** Share of items expected to sell, by category ("default" for all others). 0–1. */
  sell_through: Record<string, number>;
  /** Sale days: share of sold items sold on each day (sums to 1) and that day's discount (0–1). */
  day_shares: number[];
  day_discounts: number[];
  /** How far sell-through may swing for the low/high range (e.g. 0.15 = ±15 points). */
  sell_through_band: number;
}

export interface ReportSettings {
  intro?: string;
  methodology?: string;
  highlight_item_ids?: string[];
}

export interface WorkspaceSettings {
  /** Number of upcoming AI analyses to fail on purpose (for demos/tests of failure handling). */
  simulate_ai_failures?: number;
  /** Default commission the company charges, 0–100 (percent). */
  commission_pct?: number;
  default_fees?: Fee[];
  assumptions?: EstimateAssumptions;
  report_intro?: string;
  report_methodology?: string;
  /** Local demo company only: version of the seeded demo data (newer versions refresh the demo sales). */
  demo_version?: number;
}

export type Role = "owner" | "admin" | "pricer" | "staff";
/** "trial" is the free start; "professional", "business" and "enterprise" are earlier plans kept for existing records. */
export type PlanId = "trial" | "per_item" | "unlimited" | "professional" | "business" | "enterprise";
export type SubscriptionStatus = "trialing" | "active" | "past_due" | "canceled" | "incomplete";

/** A company (organization). Kept as "workspace" in code for continuity. */
export interface Workspace {
  id: string;
  name: string;
  settings: WorkspaceSettings;
  created_at: string;
  plan: PlanId;
  subscription_status: SubscriptionStatus;
  trial_ends_at: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  /** Allow analysis beyond the monthly allowance (billed as overage). */
  overage_allowed: boolean;
  is_demo: boolean;
  logo_path: string | null;
}

export interface User {
  id: string;
  email: string;
  name: string;
  /** scrypt hash; null for accounts that have only used magic links. */
  password_hash: string | null;
  /**
   * Legacy flag from an earlier version. NOT used for access: platform-admin
   * access comes only from an approved grant plus a verified email.
   */
  is_platform_admin: boolean;
  /** When the user proved they own this email (a link actually delivered by email). */
  email_verified_at?: string | null;
  created_at: string;
  last_login_at: string | null;
}

/**
 * Platform-admin access for one email address. "pending" = approved, waiting
 * for that address to be verified; access needs a verified email AND a
 * non-revoked grant, checked on every request.
 */
export interface PlatformAdmin {
  id: string;
  email: string;
  user_id: string | null;
  status: "pending" | "active" | "revoked";
  granted_by: string | null;
  granted_at: string;
  activated_at: string | null;
  revoked_at: string | null;
  revoked_by: string | null;
  created_at: string;
}

/** Who did what in the admin dashboard (support views of customer data, access changes). */
export interface AdminAuditEntry {
  id: string;
  admin_user_id: string | null;
  admin_email: string;
  action: string;
  target_type: string;
  target_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

/** Development/test email transport: messages are stored here instead of sent. */
export interface EmailOutboxEntry {
  id: string;
  to: string;
  subject: string;
  link: string;
  created_at: string;
}

export interface Membership {
  id: string;
  org_id: string;
  user_id: string;
  role: Role;
  created_at: string;
}

export interface Session {
  id: string;
  token_hash: string;
  user_id: string;
  /** The company this session works in; null for a platform admin without a company. */
  org_id: string | null;
  expires_at: string;
  created_at: string;
}

export interface Invite {
  id: string;
  org_id: string;
  email: string;
  role: Role;
  token_hash: string;
  invited_by: string | null;
  expires_at: string;
  accepted_at: string | null;
  created_at: string;
}

/** A sign-in provider identity linked to a user. `subject` is the provider's stable id; `email` is only what it last reported. */
export interface ExternalIdentity {
  id: string;
  user_id: string;
  provider: "google";
  subject: string;
  email: string;
  last_login_at: string | null;
  created_at: string;
}

/** A verified Google sign-in waiting for business setup ("setup") or proof of the matching account ("link"). */
export interface PendingIdentity {
  id: string;
  token_hash: string;
  purpose: "setup" | "link";
  provider: "google";
  subject: string;
  email: string;
  name: string;
  next: string;
  audience: "customer" | "admin";
  link_user_id: string | null;
  proof_token_hash: string | null;
  attempts: number;
  expires_at: string;
  created_at: string;
}

export interface LoginToken {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  used_at: string | null;
  /** "login" (magic link) or "verify_email". Missing = login (older rows). */
  purpose?: "login" | "verify_email" | "reset_password";
  /** True only when the link was actually sent by email — the only proof of owning the address. */
  email_delivered?: boolean;
  created_at: string;
}

/**
 * One item's use of the analysis allowance: reserved when its analysis is
 * queued, counted when its first analysis succeeds, released (deleted) if
 * that analysis fails. Kept when the item is deleted (no foreign key), so
 * deleting an item never gives the allowance back.
 */
export interface ItemUsage {
  id: string;
  org_id: string;
  item_id: string;
  sale_id: string | null;
  status: "reserved" | "counted";
  /** free = one of the free items; per_item = charged at the per-item price; unlimited = covered by the monthly plan; legacy = counted before this pricing (never charged). */
  charge: "free" | "per_item" | "unlimited" | "legacy";
  reserved_at: string;
  counted_at: string | null;
  /** Pay-per-item only: when this item was reported to Stripe's usage meter. */
  stripe_reported_at: string | null;
  created_at: string;
}

export interface UsageEvent {
  id: string;
  org_id: string;
  kind: "item_analysis" | "pricing";
  sale_id: string | null;
  item_id: string | null;
  /** Counted against the monthly allowance (item analyses only). */
  billable: boolean;
  input_tokens: number | null;
  output_tokens: number | null;
  cost_usd: number | null;
  created_at: string;
}

export interface AnalysisJob {
  id: string;
  org_id: string;
  sale_id: string;
  item_id: string;
  status: "queued" | "running" | "succeeded" | "failed" | "canceled";
  run_id: string | null;
  attempts: number;
  max_attempts: number;
  run_after: string;
  locked_until: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

/** One sale-day transaction for an item (a lot can sell in parts). */
export interface ItemSale {
  id: string;
  org_id: string;
  sale_id: string;
  item_id: string;
  quantity: number;
  /** Tag price for the quantity sold, before discount. */
  list_price: number;
  /** What the buyer actually paid for this quantity. */
  sold_price: number;
  discount_pct: number;
  payment_method: "cash" | "card" | "other";
  sale_day: number;
  sold_by: string | null;
  sold_at: string;
  voided_at: string | null;
  created_at: string;
}

export interface BulkLot {
  id: string;
  org_id: string;
  sale_id: string;
  name: string;
  item_ids: string[];
  disposition: "bulk_sale" | "buyout" | "donation" | "consignment";
  buyer: string | null;
  amount: number | null;
  status: "open" | "closed";
  notes: string | null;
  created_at: string;
  closed_at: string | null;
}

/** A photo uploaded in a bulk import, before it's grouped into an item. */
export interface ImportPhoto {
  id: string;
  org_id: string;
  sale_id: string;
  batch_id: string;
  storage_path: string;
  thumb_path: string;
  width: number | null;
  height: number | null;
  taken_at: string | null;
  client_modified_at: string | null;
  original_filename: string | null;
  client_upload_id: string | null;
  sort_key: number;
  item_id: string | null;
  created_at: string;
}

/** Walkthrough estimate entry: "about N items like this in this room". */
export interface RoughEntry {
  id: string;
  org_id: string;
  sale_id: string;
  room: string | null;
  category: string | null;
  description: string;
  count: number;
  low_each: number;
  high_each: number;
  created_at: string;
}

export interface DemoRequest {
  id: string;
  name: string;
  email: string;
  company: string;
  phone: string | null;
  sales_per_year: string | null;
  message: string | null;
  created_at: string;
}

export type SellStatus = "available" | "held" | "sold" | "partially_sold" | "bulk_lot" | "bought_out" | "donated" | "consigned";

export interface ItemHold {
  name: string;
  phone: string | null;
  expires_at: string;
  created_by: string | null;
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
  /** "walkthrough" = rough pre-contract estimate; "full" = item-by-item sale. */
  mode: "full" | "walkthrough";
  client_name: string | null;
  /** Null = use the company default. */
  commission_pct: number | null;
  fees: Fee[];
  /** Per-sale overrides of the company's estimate assumptions. */
  assumptions: Partial<EstimateAssumptions> | null;
  analysis_paused: boolean;
  /** room → user id responsible for it */
  room_assignments: Record<string, string>;
  report_settings: ReportSettings | null;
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

  /** Walkthrough: how many similar items this sample represents. */
  represents_count: number;
  assigned_to: string | null;
  sell_status: SellStatus;
  quantity_sold: number;
  hold: ItemHold | null;
  bulk_lot_id: string | null;
  /** Soft edit presence: who has this item open, and when they last checked in. */
  editing_by: string | null;
  editing_at: string | null;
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
  type: "csv" | "report_pdf" | "report_print" | "tags" | "evidence_report" | "estimate_report" | "settlement_print" | "settlement_pdf" | "settlement_csv" | "unsold_csv";
  /** For print exports: this records that printing was requested, not that it completed. */
  item_count: number;
  created_at: string;
}

// Re-exported from the schema module so types stay in one place.
import type { AnalysisOutput, PricingOutput } from "./schemas";
export type { AnalysisOutput, PricingOutput };
