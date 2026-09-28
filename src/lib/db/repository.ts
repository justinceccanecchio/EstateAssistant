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
  is_demo?: boolean;
}

export type ItemPatch = Partial<Omit<Item, "id" | "sale_id" | "workspace_id" | "item_number" | "created_at">>;
export type NewPhoto = Omit<ItemPhoto, "id" | "created_at" | "position"> & { id?: string; position?: number };
export type NewComparable = Omit<Comparable, "id" | "created_at">;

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
  deleteItem(itemId: string): Promise<void>;

  listPhotos(itemId: string): Promise<ItemPhoto[]>;
  listSalePhotos(saleId: string): Promise<ItemPhoto[]>;
  getPhoto(photoId: string): Promise<ItemPhoto | null>;
  addPhoto(photo: NewPhoto): Promise<ItemPhoto>;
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
    approved_price: null,
    approved_at: null,
    ai_price_at_approval: null,
    price_changed_by_operator: null,
    edit_count: 0,
    primary_photo_id: null,
    is_demo: input.is_demo ?? false,
    created_at: now,
    updated_at: now,
  };
}

export class NotFoundError extends Error {}
