import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { ActivityEntry, AnalysisRun, Comparable, Item, ItemPhoto, ItemRevision, PricingRun, Sale, Workspace } from "../types";
import { NotFoundError, PhotoLimitError, type NewItem, type Repository } from "./repository";
import { DEFAULT_WORKSPACE_NAME } from "../auth/context";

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

  /* Workspaces */
  async getWorkspace(id: string): Promise<Workspace> {
    const found = await this.maybe<Workspace>(this.client.from("workspaces").select("*").eq("id", id).maybeSingle(), "workspace");
    if (found) return found;
    return this.one<Workspace>(
      this.client.from("workspaces").upsert({ id, name: DEFAULT_WORKSPACE_NAME }).select().single(),
      "create workspace",
    );
  }
  async updateWorkspaceSettings(id: string, settings: Workspace["settings"]) {
    const ws = await this.getWorkspace(id);
    return this.one<Workspace>(
      this.client.from("workspaces").update({ settings: { ...ws.settings, ...settings } }).eq("id", id).select().single(),
      "update workspace",
    );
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
