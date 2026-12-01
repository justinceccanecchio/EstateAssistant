import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { ActivityEntry, AnalysisRun, Comparable, Item, ItemPhoto, ItemRevision, PricingRun, Sale, Workspace } from "../types";
import { NotFoundError, PhotoLimitError, type AdminDataset, type GoogleAccountResult, type NewGoogleAccount, type NewItem, type NewRow, type Repository, type RowQuery, type TableName, type Tables, type ItemUsageOutcome } from "./repository";
import type { AnalysisJob } from "../types";

/**
 * Supabase-backed repository. Uses the service-role key and therefore must
 * only ever run on the server ("server-only" import above enforces this).
 */
export class SupabaseRepository implements Repository {
  readonly mode = "supabase" as const;
  readonly client: SupabaseClient;

  constructor(url: string, serviceKey: string) {
    this.client = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  private async one<T>(p: PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>, what: string): Promise<T> {
    const { data, error } = await p;
    if (error) throw new DatabaseError(`${what}: ${error.message}`);
    if (data == null) throw new NotFoundError(`${what}: not found`);
    return data as T;
  }
  private async many<T>(p: PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string): Promise<T[]> {
    const { data, error } = await p;
    if (error) throw new DatabaseError(`${what}: ${error.message}`);
    return (data ?? []) as T[];
  }
  private async maybe<T>(p: PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string): Promise<T | null> {
    const { data, error } = await p;
    if (error) throw new DatabaseError(`${what}: ${error.message}`);
    return (data ?? null) as T | null;
  }
  private async exec(p: PromiseLike<{ error: { message: string } | null }>, what: string) {
    const { error } = await p;
    if (error) throw new DatabaseError(`${what}: ${error.message}`);
  }

  /* Workspaces (companies) */
  getWorkspace(id: string) {
    if (!isUuid(id)) return Promise.resolve(null);
    return this.maybe<Workspace>(this.client.from("workspaces").select("*").eq("id", id).maybeSingle(), "company");
  }
  listWorkspaces() {
    return this.many<Workspace>(this.client.from("workspaces").select("*").order("created_at", { ascending: false }), "companies");
  }
  createWorkspace(input: Parameters<Repository["createWorkspace"]>[0]) {
    return this.one<Workspace>(this.client.from("workspaces").insert(input).select().single(), "create company");
  }
  updateWorkspace(id: string, patch: Partial<Workspace>) {
    const { id: _id, ...rest } = patch;
    void _id;
    return this.one<Workspace>(this.client.from("workspaces").update(rest).eq("id", id).select().single(), "update company");
  }
  async updateWorkspaceSettings(id: string, settings: Workspace["settings"]) {
    const ws = await this.getWorkspace(id);
    if (!ws) throw new NotFoundError("Company not found");
    return this.updateWorkspace(id, { settings: { ...ws.settings, ...settings } });
  }

  /* Generic rows */
  private applyQuery<K extends TableName>(table: K, q: RowQuery<Tables[K]>, count = false) {
    let b = count ? this.client.from(table).select("*", { count: "exact", head: true }) : this.client.from(table).select("*");
    if (q.match) for (const [k, v] of Object.entries(q.match)) b = v === null ? b.is(k, null) : b.eq(k, v as string);
    if (q.in) b = b.in(q.in.field as string, q.in.values as never[]);
    if (q.gte) b = b.gte(q.gte.field, q.gte.value);
    if (q.lt) b = b.lt(q.lt.field, q.lt.value);
    if (q.order) b = b.order(q.order.field, { ascending: q.order.ascending ?? true });
    if (q.limit) b = b.limit(q.limit);
    return b;
  }
  insertRow<K extends TableName>(table: K, row: NewRow<Tables[K]>) {
    return this.one<Tables[K]>(this.client.from(table).insert(row).select().single(), `insert ${table}`);
  }
  async insertRows<K extends TableName>(table: K, rows: NewRow<Tables[K]>[]) {
    if (!rows.length) return [];
    return this.many<Tables[K]>(this.client.from(table).insert(rows).select(), `insert ${table}`);
  }
  updateRow<K extends TableName>(table: K, id: string, patch: Partial<Tables[K]>) {
    const { id: _id, ...rest } = patch as Record<string, unknown>;
    void _id;
    const body = table === "analysis_jobs" ? { ...rest, updated_at: new Date().toISOString() } : rest;
    return this.one<Tables[K]>(this.client.from(table).update(body).eq("id", id).select().single(), `update ${table}`);
  }
  getRow<K extends TableName>(table: K, id: string) {
    if (!isUuid(id)) return Promise.resolve(null);
    return this.maybe<Tables[K]>(this.client.from(table).select("*").eq("id", id).maybeSingle(), table);
  }
  selectRows<K extends TableName>(table: K, q: RowQuery<Tables[K]> = {}) {
    return this.many<Tables[K]>(this.applyQuery(table, q), table);
  }
  async countRows<K extends TableName>(table: K, q: RowQuery<Tables[K]> = {}) {
    const { count, error } = await this.applyQuery(table, { ...q, limit: undefined }, true);
    if (error) throw new DatabaseError(`count ${table}: ${error.message}`);
    return count ?? 0;
  }
  async deleteRows<K extends TableName>(table: K, match: Partial<Tables[K]>) {
    let b = this.client.from(table).delete();
    for (const [k, v] of Object.entries(match)) b = v === null ? b.is(k, null) : b.eq(k, v as string);
    await this.exec(b, `delete ${table}`);
  }
  async claimNextJob(now: string, leaseUntil: string, limits: Record<string, number>, defaultLimit: number) {
    // FOR UPDATE SKIP LOCKED inside claim_next_job() makes concurrent workers safe.
    const { data, error } = await this.client.rpc("claim_next_job", { p_now: now, p_lease_until: leaseUntil, p_limits: limits, p_default_limit: defaultLimit });
    if (error) throw new DatabaseError(`claim job: ${error.message}`);
    const row = Array.isArray(data) ? data[0] : data;
    return (row ?? null) as AnalysisJob | null;
  }
  async createGoogleAccount(input: NewGoogleAccount) {
    // create_google_account() does it all in one transaction; unique constraints settle simultaneous requests.
    const { data, error } = await this.client.rpc("create_google_account", {
      p_subject: input.subject,
      p_email: input.email,
      p_name: input.name,
      p_company: input.company?.name ?? null,
      p_settings: input.company?.settings ?? null,
    });
    if (error) throw new DatabaseError(`create Google account: ${error.message}`);
    const row = (Array.isArray(data) ? data[0] : data) as { out_outcome: GoogleAccountResult["outcome"]; out_user_id: string | null; out_org_id: string | null };
    return { outcome: row.out_outcome, userId: row.out_user_id, orgId: row.out_org_id } as GoogleAccountResult;
  }
  async linkExternalIdentity(row: Parameters<Repository["linkExternalIdentity"]>[0]) {
    const { error } = await this.client.from("external_identities").insert(row);
    if (error?.code === "23505") return false; // unique violation: that identity or this user's link already exists
    if (error) throw new DatabaseError(`link identity: ${error.message}`);
    return true;
  }
  async claimAccountWithGoogle(row: Parameters<Repository["claimAccountWithGoogle"]>[0]) {
    // claim_account_with_google() does it all in one transaction.
    const { data, error } = await this.client.rpc("claim_account_with_google", { p_user_id: row.user_id, p_subject: row.subject, p_email: row.email });
    if (error) throw new DatabaseError(`claim account: ${error.message}`);
    return data === true;
  }
  async acquireLock(key: string, holder: string, ttlMs: number) {
    const { data, error } = await this.client.rpc("acquire_billing_lock", { p_key: key, p_holder: holder, p_ttl_seconds: Math.max(1, Math.ceil(ttlMs / 1000)) });
    if (error) throw new DatabaseError(`acquire lock: ${error.message}`);
    return data === true;
  }
  async releaseLock(key: string, holder: string) {
    const { error } = await this.client.rpc("release_billing_lock", { p_key: key, p_holder: holder });
    if (error) throw new DatabaseError(`release lock: ${error.message}`);
  }
  async reserveItemUsage(orgId: string, items: { itemId: string; saleId: string | null }[], opts: Parameters<Repository["reserveItemUsage"]>[2]) {
    if (!items.length) return {};
    // reserve_item_usage() locks the company row, so simultaneous requests on any server reserve one at a time.
    const { data, error } = await this.client.rpc("reserve_item_usage", {
      p_org: orgId,
      p_items: items.map((i) => ({ item_id: i.itemId, sale_id: i.saleId })),
      p_free_limit: opts.freeLimit,
      p_paid_charge: opts.paidCharge,
      p_stale_before: opts.staleBefore,
    });
    if (error) throw new DatabaseError(`reserve item usage: ${error.message}`);
    const out: Record<string, ItemUsageOutcome> = {};
    for (const r of (data ?? []) as { out_item_id: string; out_outcome: ItemUsageOutcome }[]) out[r.out_item_id] ??= r.out_outcome;
    return out;
  }

  /* Sales */
  listSales(workspaceId: string) {
    return this.many<Sale>(this.client.from("sales").select("*").eq("workspace_id", workspaceId).order("updated_at", { ascending: false }), "sales");
  }
  getSale(workspaceId: string, saleId: string) {
    if (!isUuid(saleId)) return Promise.resolve(null);
    return this.maybe<Sale>(this.client.from("sales").select("*").eq("id", saleId).eq("workspace_id", workspaceId).maybeSingle(), "sale");
  }
  async createSale(input: Parameters<Repository["createSale"]>[0]) {
    await this.getWorkspace(input.workspace_id);
    return this.one<Sale>(this.client.from("sales").insert(input).select().single(), "create sale");
  }
  updateSale(saleId: string, patch: Partial<Sale>) {
    const { id: _id, ...rest } = patch;
    void _id;
    return this.one<Sale>(this.client.from("sales").update(rest).eq("id", saleId).select().single(), "update sale");
  }
  async deleteSale(saleId: string) {
    await this.exec(this.client.from("sales").delete().eq("id", saleId), "delete sale");
  }

  /* Items */
  listWorkspaceItems(workspaceId: string) {
    return this.many<Item>(this.client.from("items").select("*").eq("workspace_id", workspaceId), "items");
  }
  listItems(saleId: string) {
    return this.many<Item>(this.client.from("items").select("*").eq("sale_id", saleId).order("item_number"), "items");
  }
  getItem(itemId: string) {
    if (!isUuid(itemId)) return Promise.resolve(null);
    return this.maybe<Item>(this.client.from("items").select("*").eq("id", itemId).maybeSingle(), "item");
  }
  async createItem(input: NewItem) {
    const result = await this.one<{ item: Item; created: boolean }>(
      this.client.rpc("create_item", {
        p_sale_id: input.sale_id,
        p_workspace_id: input.workspace_id,
        p_client_request_id: input.client_request_id,
        p_quick_label: input.quick_label ?? null,
        p_operator_notes: input.operator_notes ?? null,
        p_quantity: input.quantity ?? 1,
        p_is_demo: input.is_demo ?? false,
      }),
      "create item",
    );
    return result;
  }
  async createItems(saleId: string, workspaceId: string, inputs: Omit<NewItem, "sale_id" | "workspace_id">[]) {
    if (!inputs.length) return [];
    // Reserve a block of item numbers atomically, then insert.
    const { data: start, error } = await this.client.rpc("reserve_item_numbers", { p_sale_id: saleId, p_workspace_id: workspaceId, p_count: inputs.length });
    if (error) throw new DatabaseError(`reserve item numbers: ${error.message}`);
    const rows = inputs.map((input, i) => ({
      sale_id: saleId,
      workspace_id: workspaceId,
      item_number: (start as number) + i,
      client_request_id: input.client_request_id,
      quick_label: input.quick_label ?? null,
      operator_notes: input.operator_notes ?? null,
      quantity: input.quantity ?? 1,
      is_group: (input.quantity ?? 1) > 1,
      location: input.location ?? null,
      is_demo: input.is_demo ?? false,
      represents_count: input.represents_count ?? 1,
      ...(input.fields ?? {}),
    }));
    const out: Item[] = [];
    for (let i = 0; i < rows.length; i += 500) out.push(...(await this.many<Item>(this.client.from("items").insert(rows.slice(i, i + 500)).select(), "create items")));
    return out;
  }
  async updateItems(itemIds: string[], patch: Partial<Item>) {
    const { id: _id, ...rest } = patch;
    void _id;
    for (let i = 0; i < itemIds.length; i += 300) await this.exec(this.client.from("items").update(rest).in("id", itemIds.slice(i, i + 300)), "update items");
  }
  async updateItemsEach(patches: { id: string; patch: Partial<Item> }[]) {
    // Small parallel batches keep bulk actions quick without flooding the database.
    for (let i = 0; i < patches.length; i += 25) {
      await Promise.all(patches.slice(i, i + 25).map(({ id, patch }) => this.updateItem(id, patch)));
    }
  }
  updateItem(itemId: string, patch: Partial<Item>) {
    const { id: _id, ...rest } = patch;
    void _id;
    return this.one<Item>(this.client.from("items").update(rest).eq("id", itemId).select().single(), "update item");
  }
  async claimAnalysisRun(itemId: string, runId: string, startedAt: string, staleBefore: string) {
    // Conditional update = atomic claim: only one concurrent request can match.
    return this.maybe<Item>(
      this.client
        .from("items")
        .update({
          status: "analyzing",
          ai_status: "queued",
          ai_stage: "queued",
          ai_error: null,
          current_analysis_run_id: runId,
          analysis_started_at: startedAt,
        })
        .eq("id", itemId)
        .neq("status", "approved")
        .or(`ai_status.not.in.(queued,running),analysis_started_at.is.null,analysis_started_at.lt.${staleBefore}`)
        .select()
        .maybeSingle(),
      "claim analysis",
    );
  }
  updateItemIfRun(itemId: string, runId: string, patch: Partial<Item>) {
    const { id: _id, ...rest } = patch;
    void _id;
    return this.maybe<Item>(
      this.client.from("items").update(rest).eq("id", itemId).eq("current_analysis_run_id", runId).select().maybeSingle(),
      "update item (run-guarded)",
    );
  }
  async deleteItem(itemId: string) {
    await this.exec(this.client.from("items").delete().eq("id", itemId), "delete item");
  }

  /* Photos */
  listPhotos(itemId: string) {
    return this.many<ItemPhoto>(this.client.from("item_photos").select("*").eq("item_id", itemId).order("position").order("created_at"), "photos");
  }
  listSalePhotos(saleId: string) {
    return this.many<ItemPhoto>(this.client.from("item_photos").select("*").eq("sale_id", saleId).order("position"), "photos");
  }
  getPhoto(photoId: string) {
    if (!isUuid(photoId)) return Promise.resolve(null);
    return this.maybe<ItemPhoto>(this.client.from("item_photos").select("*").eq("id", photoId).maybeSingle(), "photo");
  }
  async adminDataset(opts: { activityLimit?: number } = {}) {
    const [workspaces, sales, items, analysisRuns, pricingRuns, activity] = await Promise.all([
      this.many<Workspace>(this.client.from("workspaces").select("*"), "admin workspaces"),
      this.many<Sale>(this.client.from("sales").select("*"), "admin sales"),
      this.many<Item>(this.client.from("items").select("*"), "admin items"),
      this.many<AdminDataset["analysisRuns"][number]>(
        this.client.from("ai_analysis_runs").select("id,item_id,operation,provider,model,prompt_version,status,error,error_code,latency_ms,input_tokens,output_tokens,estimated_cost_usd,started_at,completed_at"),
        "admin analysis runs",
      ),
      this.many<AdminDataset["pricingRuns"][number]>(this.client.from("pricing_runs").select("id,item_id,provider,status,estimated_cost_usd,created_at"), "admin pricing runs"),
      this.many<ActivityEntry>(this.client.from("activity_log").select("*").order("created_at", { ascending: false }).limit(opts.activityLimit ?? 500), "admin activity"),
    ]);
    return { workspaces, sales, items, analysisRuns, pricingRuns, activity };
  }
  async addPhotosBulk(photos: Parameters<Repository["addPhotosBulk"]>[0]) {
    const out: ItemPhoto[] = [];
    for (let i = 0; i < photos.length; i += 500) {
      out.push(...(await this.many<ItemPhoto>(this.client.from("item_photos").insert(photos.slice(i, i + 500).map((p, j) => ({ ...p, position: p.position ?? j }))).select(), "add photos")));
    }
    const first = new Map<string, ItemPhoto>();
    for (const r of out) if (!first.has(r.item_id) || r.position < first.get(r.item_id)!.position) first.set(r.item_id, r);
    for (const [itemId, photo] of first) await this.exec(this.client.from("items").update({ primary_photo_id: photo.id }).eq("id", itemId).is("primary_photo_id", null), "set primary photo");
    return out;
  }
  async addPhoto(photo: Parameters<Repository["addPhoto"]>[0], maxPhotos: number) {
    const existing = await this.listPhotos(photo.item_id);
    if (photo.client_upload_id) {
      const dup = existing.find((p) => p.client_upload_id === photo.client_upload_id);
      if (dup) return { photo: dup, created: false };
    }
    // A database trigger enforces the same limit under concurrent inserts.
    if (existing.length >= maxPhotos) throw new PhotoLimitError(`An item can have up to ${maxPhotos} photos.`);
    const position = photo.position ?? (existing.length ? Math.max(...existing.map((p) => p.position)) + 1 : 0);
    const { data, error } = await this.client.from("item_photos").insert({ ...photo, position }).select().single();
    if (error) {
      if (/photo limit/i.test(error.message)) throw new PhotoLimitError(`An item can have up to ${maxPhotos} photos.`);
      if (error.code === "23505" && photo.client_upload_id) {
        const dup = (await this.listPhotos(photo.item_id)).find((p) => p.client_upload_id === photo.client_upload_id);
        if (dup) return { photo: dup, created: false };
      }
      throw new DatabaseError(`add photo: ${error.message}`);
    }
    const ordered = await this.listPhotos(photo.item_id);
    await this.exec(this.client.from("items").update({ primary_photo_id: ordered[0]?.id ?? null }).eq("id", photo.item_id), "set primary photo");
    return { photo: data as ItemPhoto, created: true };
  }
  async setPhotoPositions(itemId: string, orderedIds: string[]) {
    await Promise.all(
      orderedIds.map((id, position) =>
        this.exec(this.client.from("item_photos").update({ position }).eq("id", id).eq("item_id", itemId), "reorder photos"),
      ),
    );
  }
  async deletePhoto(photoId: string) {
    await this.exec(this.client.from("item_photos").delete().eq("id", photoId), "delete photo");
  }

  /* Comparables */
  listComparables(itemId: string) {
    return this.many<Comparable>(this.client.from("comparables").select("*").eq("item_id", itemId).order("created_at"), "comparables");
  }
  async listWorkspaceComparables(workspaceId: string, filter: { sourceType?: Comparable["source_type"] }) {
    let q = this.client.from("comparables").select("*, items!inner(workspace_id)").eq("items.workspace_id", workspaceId);
    if (filter.sourceType) q = q.eq("source_type", filter.sourceType);
    const rows = await this.many<Comparable & { items?: unknown }>(q, "company comparables");
    return rows.map(({ items: _i, ...c }) => (void _i, c as Comparable));
  }
  async listSaleComparables(saleId: string) {
    const items = await this.listItems(saleId);
    if (!items.length) return [];
    return this.many<Comparable>(
      this.client.from("comparables").select("*").in("item_id", items.map((i) => i.id)),
      "comparables",
    );
  }
  async addComparables(comps: Parameters<Repository["addComparables"]>[0]) {
    if (!comps.length) return [];
    const next = new Map<string, number>();
    for (const itemId of new Set(comps.map((c) => c.item_id))) {
      const existing = await this.listComparables(itemId);
      next.set(itemId, existing.reduce((m, c) => Math.max(m, c.ref_number ?? 0), 0) + 1);
    }
    const rows = comps.map((c) => {
      const ref = next.get(c.item_id)!;
      next.set(c.item_id, ref + 1);
      return { ...c, ref_number: ref };
    });
    return this.many<Comparable>(this.client.from("comparables").insert(rows).select(), "add comparables");
  }
  updateComparable(compId: string, patch: Partial<Comparable>) {
    const { id: _id, item_id: _item, ref_number: _ref, ...rest } = patch;
    void _id;
    void _item;
    void _ref;
    return this.one<Comparable>(this.client.from("comparables").update(rest).eq("id", compId).select().single(), "update comparable");
  }
  async deleteComparable(compId: string) {
    await this.exec(this.client.from("comparables").delete().eq("id", compId), "delete comparable");
  }

  /* AI runs */
  insertAnalysisRun(run: Parameters<Repository["insertAnalysisRun"]>[0]) {
    return this.one<AnalysisRun>(this.client.from("ai_analysis_runs").insert(run).select().single(), "insert analysis run");
  }
  updateAnalysisRun(id: string, patch: Partial<AnalysisRun>) {
    return this.one<AnalysisRun>(this.client.from("ai_analysis_runs").update(patch).eq("id", id).select().single(), "update analysis run");
  }
  listAnalysisRuns(itemId: string) {
    return this.many<AnalysisRun>(
      this.client.from("ai_analysis_runs").select("*").eq("item_id", itemId).order("started_at", { ascending: false }),
      "analysis runs",
    );
  }
  insertPricingRun(run: Parameters<Repository["insertPricingRun"]>[0]) {
    return this.one<PricingRun>(this.client.from("pricing_runs").insert(run).select().single(), "insert pricing run");
  }
  listPricingRuns(itemId: string) {
    return this.many<PricingRun>(
      this.client.from("pricing_runs").select("*").eq("item_id", itemId).order("created_at", { ascending: false }),
      "pricing runs",
    );
  }

  /* History */
  async insertRevisions(revs: Parameters<Repository["insertRevisions"]>[0]) {
    if (!revs.length) return;
    await this.exec(this.client.from("item_revisions").insert(revs), "insert revisions");
  }
  listRevisions(itemId: string) {
    return this.many<ItemRevision>(
      this.client.from("item_revisions").select("*").eq("item_id", itemId).order("created_at", { ascending: false }),
      "revisions",
    );
  }
  async logActivity(entry: Parameters<Repository["logActivity"]>[0]) {
    await this.exec(this.client.from("activity_log").insert(entry), "log activity");
  }
  listActivity(filter: { saleId?: string; itemId?: string; limit?: number }) {
    let q = this.client.from("activity_log").select("*").order("created_at", { ascending: false }).limit(filter.limit ?? 100);
    if (filter.saleId) q = q.eq("sale_id", filter.saleId);
    if (filter.itemId) q = q.eq("item_id", filter.itemId);
    return this.many<ActivityEntry>(q, "activity");
  }
  async insertExport(rec: Parameters<Repository["insertExport"]>[0]) {
    await this.exec(this.client.from("exports").insert(rec), "insert export");
  }
}

export class DatabaseError extends Error {}

function isUuid(v: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}
