import type {
  ActivityEntry,
  AdminAuditEntry,
  EmailOutboxEntry,
  ExternalIdentity,
  PlatformAdmin,
  AnalysisJob,
  AnalysisRun,
  BulkLot,
  Comparable,
  DemoRequest,
  ExportRecord,
  ImportPhoto,
  Invite,
  Item,
  ItemPhoto,
  ItemRevision,
  ItemSale,
  LoginToken,
  Membership,
  PendingIdentity,
  PricingRun,
  RoughEntry,
  Sale,
  Session,
  UsageEvent,
  ItemUsage,
  User,
  Workspace,
  WorkspaceSettings,
} from "../types";

export type NewSale = Pick<Sale, "workspace_id" | "name" | "address" | "city" | "state" | "zip" | "start_date" | "end_date" | "notes"> &
  Partial<Pick<Sale, "is_demo" | "status" | "mode" | "client_name" | "commission_pct" | "fees">>;

export type NewWorkspace = Pick<Workspace, "name"> & Partial<Omit<Workspace, "id" | "created_at" | "name">> & { id?: string };

/** Simple tables accessed through the generic row API. */
export interface Tables {
  users: User;
  memberships: Membership;
  sessions: Session;
  invites: Invite;
  login_tokens: LoginToken;
  usage_events: UsageEvent;
  analysis_jobs: AnalysisJob;
  item_sales: ItemSale;
  bulk_lots: BulkLot;
  import_photos: ImportPhoto;
  rough_entries: RoughEntry;
  demo_requests: DemoRequest;
  platform_admins: PlatformAdmin;
  admin_audit: AdminAuditEntry;
  email_outbox: EmailOutboxEntry;
  item_usage: ItemUsage;
  external_identities: ExternalIdentity;
  pending_identities: PendingIdentity;
}
export type TableName = keyof Tables;
export interface NewGoogleAccount {
  subject: string;
  email: string;
  name: string;
  /** The business to create with this user as owner; null for an account that joins or needs no company. */
  company: { name: string; settings: WorkspaceSettings } | null;
}
export type GoogleAccountResult = { outcome: "created" | "existing"; userId: string; orgId: string | null } | { outcome: "email_taken"; userId: null; orgId: null };
export type ItemUsageOutcome = "existing" | "free" | "paid" | "blocked";
export type NewRow<T> = Omit<T, "id" | "created_at" | "updated_at"> & { id?: string; created_at?: string };

export interface RowQuery<T> {
  match?: Partial<T>;
  in?: { field: keyof T & string; values: (string | number)[] };
  gte?: { field: keyof T & string; value: string | number };
  lt?: { field: keyof T & string; value: string | number };
  order?: { field: keyof T & string; ascending?: boolean };
  limit?: number;
}

export interface NewItem {
  sale_id: string;
  workspace_id: string;
  client_request_id: string | null;
  quick_label?: string | null;
  operator_notes?: string | null;
  quantity?: number;
  location?: string | null;
  is_demo?: boolean;
  represents_count?: number;
  /** Extra fields set at creation (bulk import / CSV / seeding). */
  fields?: ItemPatch;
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
 * Everything the platform-admin dashboard reads across companies. Only
 * lib/admin/* may call adminDataset(), and only behind requirePlatformAdmin:
 * normal customer code always reads through company-scoped methods.
 */
export interface AdminDataset {
  workspaces: Workspace[];
  sales: Sale[];
  items: Item[];
  analysisRuns: Omit<AnalysisRun, "output" | "input_summary">[];
  pricingRuns: Pick<PricingRun, "id" | "item_id" | "provider" | "status" | "estimated_cost_usd" | "created_at">[];
  activity: ActivityEntry[];
}

/**
 * Persistence boundary. Two implementations exist: Supabase (production)
 * and a local JSON file store (demo / no-configuration mode).
 *
 * Ownership: every sale and item carries workspace_id (the company). The
 * signed-in user's company comes from lib/auth/context.ts, and every service
 * scopes reads and writes to it.
 */
export interface Repository {
  readonly mode: "supabase" | "local";

  getWorkspace(id: string): Promise<Workspace | null>;
  listWorkspaces(): Promise<Workspace[]>;
  createWorkspace(input: NewWorkspace): Promise<Workspace>;
  updateWorkspace(id: string, patch: Partial<Workspace>): Promise<Workspace>;
  /** Merge settings (shallow). */
  updateWorkspaceSettings(id: string, settings: WorkspaceSettings): Promise<Workspace>;

  /**
   * All at once, safe across requests and servers: create the user, the Google
   * identity and any company. A Google identity that already has an account
   * returns "existing"; an email already in use returns "email_taken". Neither creates anything.
   */
  createGoogleAccount(input: NewGoogleAccount): Promise<GoogleAccountResult>;
  /** Link an identity to a user. False if that identity or that user's identity for this provider already exists. */
  linkExternalIdentity(row: Pick<ExternalIdentity, "user_id" | "provider" | "subject" | "email">): Promise<boolean>;
  /**
   * All at once: link a Google identity after mailbox proof. If the address was never
   * confirmed, also remove the password, end every session and spent one-time link, and
   * mark it confirmed. False, with nothing changed, if the link is refused.
   */
  claimAccountWithGoogle(row: Pick<ExternalIdentity, "user_id" | "subject" | "email">): Promise<boolean>;

  /* Generic row API for simple tables (users, sessions, jobs, sold records, …). */
  insertRow<K extends TableName>(table: K, row: NewRow<Tables[K]>): Promise<Tables[K]>;
  insertRows<K extends TableName>(table: K, rows: NewRow<Tables[K]>[]): Promise<Tables[K][]>;
  updateRow<K extends TableName>(table: K, id: string, patch: Partial<Tables[K]>): Promise<Tables[K]>;
  getRow<K extends TableName>(table: K, id: string): Promise<Tables[K] | null>;
  selectRows<K extends TableName>(table: K, query?: RowQuery<Tables[K]>): Promise<Tables[K][]>;
  countRows<K extends TableName>(table: K, query?: RowQuery<Tables[K]>): Promise<number>;
  deleteRows<K extends TableName>(table: K, match: Partial<Tables[K]>): Promise<void>;

  /**
   * Atomically claim the next runnable analysis job: queued and due, or
   * running with an expired lease (crashed worker). Skips paused sales and
   * companies already at their concurrency limit.
   */
  claimNextJob(now: string, leaseUntil: string, limits: Record<string, number>, defaultLimit: number): Promise<AnalysisJob | null>;

  /**
   * Atomically reserve allowance for items about to be analyzed, one company
   * at a time (safe across requests and servers). Per item, in order:
   * "existing" (already reserved or counted: no new allowance), "free" (one
   * of the free items), "paid" (charged as paidCharge), or "blocked" (no free
   * items left and no paid choice). Reservations older than staleBefore with
   * no queued or running job are released first.
   */
  /**
   * Take a short lease on a key, shared by every server instance (billing
   * changes). True if this holder now has it; an expired lease can be taken over.
   */
  acquireLock(key: string, holder: string, ttlMs: number): Promise<boolean>;
  /** Release a lease, only if this holder still has it. */
  releaseLock(key: string, holder: string): Promise<void>;

  reserveItemUsage(
    orgId: string,
    items: { itemId: string; saleId: string | null }[],
    opts: { freeLimit: number; paidCharge: "per_item" | "unlimited" | "legacy" | null; staleBefore: string },
  ): Promise<Record<string, ItemUsageOutcome>>;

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
  /** Create many items at once with consecutive item numbers (bulk import, seeding). */
  createItems(saleId: string, workspaceId: string, inputs: Omit<NewItem, "sale_id" | "workspace_id">[]): Promise<Item[]>;
  updateItem(itemId: string, patch: ItemPatch): Promise<Item>;
  /** Apply the same patch to many items (bulk actions). */
  updateItems(itemIds: string[], patch: ItemPatch): Promise<void>;
  /** Apply a different patch to each item in one write where possible (bulk approve, pricing rules). */
  updateItemsEach(patches: { id: string; patch: ItemPatch }[]): Promise<void>;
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
  /** Insert many photos at once (seeding, bulk import); sets each item's primary photo. No limit check. */
  addPhotosBulk(photos: NewPhoto[]): Promise<ItemPhoto[]>;
  setPhotoPositions(itemId: string, orderedIds: string[]): Promise<void>;
  deletePhoto(photoId: string): Promise<void>;

  listComparables(itemId: string): Promise<Comparable[]>;
  listSaleComparables(saleId: string): Promise<Comparable[]>;
  addComparables(comps: NewComparable[]): Promise<Comparable[]>;
  listWorkspaceComparables(workspaceId: string, filter: { sourceType?: Comparable["source_type"] }): Promise<Comparable[]>;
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

  /** Platform-admin only (see AdminDataset). */
  adminDataset(opts?: { activityLimit?: number }): Promise<AdminDataset>;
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
    represents_count: input.represents_count ?? 1,
    assigned_to: null,
    sell_status: "available",
    quantity_sold: 0,
    hold: null,
    bulk_lot_id: null,
    editing_by: null,
    editing_at: null,
    ...(input.fields ?? {}),
    created_at: now,
    updated_at: now,
  };
}

export class NotFoundError extends Error {}

export function defaultWorkspace(input: NewWorkspace, id: string, now: string): Workspace {
  return {
    id,
    settings: {},
    created_at: now,
    plan: "trial",
    subscription_status: "trialing",
    trial_ends_at: null,
    current_period_start: null,
    current_period_end: null,
    stripe_customer_id: null,
    stripe_subscription_id: null,
    overage_allowed: false,
    is_demo: false,
    logo_path: null,
    ...input,
  };
}

export function defaultSaleFields(): Pick<Sale, "mode" | "client_name" | "commission_pct" | "fees" | "assumptions" | "analysis_paused" | "room_assignments" | "report_settings"> {
  return { mode: "full", client_name: null, commission_pct: null, fees: [], assumptions: null, analysis_paused: false, room_assignments: {}, report_settings: null };
}
