import type {
  ActivityEntry,
  AnalysisRun,
  Comparable,
  ExportRecord,
  Item,
  ItemPhoto,
  ItemRevision,
  PricingRun,
  Sale,
  Workspace,
  WorkspaceSettings,
} from "../types";

export type NewSale = Pick<Sale, "workspace_id" | "name" | "address" | "city" | "state" | "zip" | "start_date" | "end_date" | "notes"> &
  Partial<Pick<Sale, "is_demo" | "status">>;

export interface NewItem {
  sale_id: string;
  workspace_id: string;
  client_request_id: string | null;
  quick_label?: string | null;
  operator_notes?: string | null;
  quantity?: number;
  location?: string | null;
  is_demo?: boolean;
}

export type ItemPatch = Partial<Omit<Item, "id" | "sale_id" | "workspace_id" | "item_number" | "created_at">>;
export type NewPhoto = Omit<ItemPhoto, "id" | "created_at" | "position" | "client_upload_id"> & {
  id?: string;
  position?: number;
  client_upload_id?: string | null;
};
/** ref_number is assigned by the repository (next C-number for the item). */
export type NewComparable = Omit<Comparable, "id" | "created_at" | "ref_number">;

export class PhotoLimitError extends Error {}

/**
 * Persistence boundary. Two implementations exist: Supabase (production)
 * and a local JSON file store (demo / no-configuration mode).
 *
 * Ownership: every sale and item carries workspace_id. When authentication is
 * added, the current user's workspace comes from lib/auth/context.ts and
 * row-level security enforces the same rule in Postgres.
 */
export interface Repository {
  readonly mode: "supabase" | "local";

  getWorkspace(id: string): Promise<Workspace>;
  updateWorkspaceSettings(id: string, settings: WorkspaceSettings): Promise<Workspace>;

  listSales(workspaceId: string): Promise<Sale[]>;
  getSale(workspaceId: string, saleId: string): Promise<Sale | null>;
  createSale(input: NewSale): Promise<Sale>;
  updateSale(saleId: string, patch: Partial<Sale>): Promise<Sale>;
  deleteSale(saleId: string): Promise<void>;

  listWorkspaceItems(workspaceId: string): Promise<Item[]>;
  listItems(saleId: string): Promise<Item[]>;
  getItem(itemId: string): Promise<Item | null>;
  /** Atomically assigns the next item number. Idempotent on (sale_id, client_request_id). */
  createItem(input: NewItem): Promise<{ item: Item; created: boolean }>;
  updateItem(itemId: string, patch: ItemPatch): Promise<Item>;
  /**
   * Atomically start an analysis run: succeeds only if no other run is in
   * flight (or the in-flight run started before staleBefore) and the item is
   * not approved. Returns the updated item, or null if the claim was lost.
   */
  claimAnalysisRun(itemId: string, runId: string, startedAt: string, staleBefore: string): Promise<Item | null>;
  /** Update only if the item's current analysis run is still runId (else null: superseded). */
  updateItemIfRun(itemId: string, runId: string, patch: ItemPatch): Promise<Item | null>;
  deleteItem(itemId: string): Promise<void>;

  listPhotos(itemId: string): Promise<ItemPhoto[]>;
  listSalePhotos(saleId: string): Promise<ItemPhoto[]>;
  getPhoto(photoId: string): Promise<ItemPhoto | null>;
  /**
   * Insert a photo. Idempotent on (item_id, client_upload_id); throws
   * PhotoLimitError when the item already has maxPhotos photos.
   */
  addPhoto(photo: NewPhoto, maxPhotos: number): Promise<{ photo: ItemPhoto; created: boolean }>;
  setPhotoPositions(itemId: string, orderedIds: string[]): Promise<void>;
  deletePhoto(photoId: string): Promise<void>;

  listComparables(itemId: string): Promise<Comparable[]>;
  listSaleComparables(saleId: string): Promise<Comparable[]>;
  addComparables(comps: NewComparable[]): Promise<Comparable[]>;
  updateComparable(compId: string, patch: Partial<Comparable>): Promise<Comparable>;
  deleteComparable(compId: string): Promise<void>;

  insertAnalysisRun(run: Omit<AnalysisRun, "id"> & { id?: string }): Promise<AnalysisRun>;
  updateAnalysisRun(id: string, patch: Partial<AnalysisRun>): Promise<AnalysisRun>;
  listAnalysisRuns(itemId: string): Promise<AnalysisRun[]>;

  insertPricingRun(run: Omit<PricingRun, "id" | "created_at">): Promise<PricingRun>;
  listPricingRuns(itemId: string): Promise<PricingRun[]>;

  insertRevisions(revs: Omit<ItemRevision, "id" | "created_at">[]): Promise<void>;
  listRevisions(itemId: string): Promise<ItemRevision[]>;

  logActivity(entry: Omit<ActivityEntry, "id" | "created_at">): Promise<void>;
  listActivity(filter: { saleId?: string; itemId?: string; limit?: number }): Promise<ActivityEntry[]>;

  insertExport(rec: Omit<ExportRecord, "id" | "created_at">): Promise<void>;
}

export function defaultItemFields(input: NewItem, itemNumber: number, id: string, now: string): Item {
  return {
    id,
    sale_id: input.sale_id,
    workspace_id: input.workspace_id,
    item_number: itemNumber,
    client_request_id: input.client_request_id,
    status: "draft",
    ai_status: "idle",
    ai_error: null,
    current_analysis_run_id: null,
    analysis_started_at: null,
    ai_completed_at: null,
    ai_stage: null,
    analysis_photo_ids: null,
    analyzed_photo_ids: [],
    quick_label: input.quick_label ?? null,
    title: null,
    category: null,
    description: null,
    brand: null,
    model: null,
    material: null,
    dimensions: null,
    condition: "unknown",
    condition_notes: null,
    functional_status: "unknown",
    quantity: input.quantity ?? 1,
    is_group: (input.quantity ?? 1) > 1,
    location: input.location ?? null,
    operator_notes: input.operator_notes ?? null,
    ai_notes: null,
    identification_evidence: [],
    visible_identifiers: [],
    missing_information: [],
    search_terms: [],
    field_basis: {},
    field_sources: {},
    specialist_review: false,
    specialist_review_reason: null,
    ai_draft: null,
    suggested_low: null,
    suggested_high: null,
    suggested_tag_price: null,
    evidence_quality: null,
    pricing_rationale: null,
    pricing_warnings: [],
    latest_pricing_run_id: null,
    pricing_fingerprint: null,
    pricing_inputs: null,
    draft_price: null,
    approved_price: null,
    approved_at: null,
    ai_price_at_approval: null,
    price_changed_by_operator: null,
    approval_record: null,
    edit_count: 0,
    primary_photo_id: null,
    is_demo: input.is_demo ?? false,
    created_at: now,
    updated_at: now,
  };
}

export class NotFoundError extends Error {}
