import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { backfillItemUsage } from "./item-usage-backfill";
import type { ActivityEntry, AnalysisJob, AnalysisRun, Comparable, ExportRecord, Item, ItemPhoto, ItemRevision, PricingRun, Sale, Workspace } from "../types";
import {
  defaultItemFields,
  defaultSaleFields,
  defaultWorkspace,
  NotFoundError,
  PhotoLimitError,
  type GoogleAccountResult,
  type NewGoogleAccount,
  type NewItem,
  type NewRow,
  type Repository,
  type RowQuery,
  type TableName,
  type Tables,
  type ItemUsageOutcome,
} from "./repository";

type TableData = { [K in TableName]: Tables[K][] };

interface LocalData extends TableData {
  version: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  workspaces: Workspace[];
  sales: Sale[];
  items: Item[];
  item_photos: ItemPhoto[];
  comparables: Comparable[];
  ai_analysis_runs: AnalysisRun[];
  pricing_runs: PricingRun[];
  item_revisions: ItemRevision[];
  activity_log: ActivityEntry[];
  exports: ExportRecord[];
}

const TABLES: TableName[] = [
  "users",
  "memberships",
  "sessions",
  "invites",
  "login_tokens",
  "usage_events",
  "analysis_jobs",
  "item_sales",
  "bulk_lots",
  "import_photos",
  "rough_entries",
  "demo_requests",
  "platform_admins",
  "admin_audit",
  "email_outbox",
  "item_usage",
  "external_identities",
  "pending_identities",
];

function emptyData(): LocalData {
  return {
    version: 7,
    users: [],
    memberships: [],
    sessions: [],
    invites: [],
    login_tokens: [],
    usage_events: [],
    analysis_jobs: [],
    item_sales: [],
    bulk_lots: [],
    import_photos: [],
    rough_entries: [],
    demo_requests: [],
    platform_admins: [],
    admin_audit: [],
    email_outbox: [],
    item_usage: [],
    external_identities: [],
    pending_identities: [],
    workspaces: [],
    sales: [],
    items: [],
    item_photos: [],
    comparables: [],
    ai_analysis_runs: [],
    pricing_runs: [],
    item_revisions: [],
    activity_log: [],
    exports: [],
  };
}

const now = () => new Date().toISOString();
const clone = <T>(v: T): T => structuredClone(v);

/**
 * JSON-file repository for demo mode. All mutations run through one
 * in-process queue and are written atomically (temp file + rename), so a
 * crash mid-write never corrupts the store.
 */
export class LocalRepository implements Repository {
  readonly mode = "local" as const;
  private file: string;
  private queue: Promise<unknown> = Promise.resolve();
  private cache: { mtimeMs: number; data: LocalData } | null = null;

  constructor(private dataDir: string) {
    this.file = path.join(dataDir, "db.json");
  }

  private async read(): Promise<LocalData> {
    try {
      const stat = await fs.stat(this.file);
      if (this.cache && this.cache.mtimeMs === stat.mtimeMs) return this.cache.data;
      const data = upgrade(JSON.parse(await fs.readFile(this.file, "utf8")) as LocalData);
      this.cache = { mtimeMs: stat.mtimeMs, data };
      return data;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return emptyData();
      throw err;
    }
  }

  private async write(data: LocalData) {
    await fs.mkdir(this.dataDir, { recursive: true });
    const tmp = `${this.file}.${process.pid}.${randomUUID()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data));
    await fs.rename(tmp, this.file);
    const stat = await fs.stat(this.file);
    this.cache = { mtimeMs: stat.mtimeMs, data };
  }

  /** Serialize read-modify-write cycles. */
  private mutate<T>(fn: (data: LocalData) => T | Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      const data = clone(await this.read());
      const result = await fn(data);
      await this.write(data);
      return clone(result);
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async query<T>(fn: (data: LocalData) => T): Promise<T> {
    await this.queue;
    return clone(fn(await this.read()));
  }

  async isEmpty(): Promise<boolean> {
    try {
      await fs.stat(this.file);
      return false;
    } catch {
      return true;
    }
  }

  /* Workspaces (companies) */
  getWorkspace(id: string) {
    return this.query((d) => d.workspaces.find((w) => w.id === id) ?? null);
  }
  listWorkspaces() {
    return this.query((d) => [...d.workspaces].sort(byDesc("created_at")));
  }
  createWorkspace(input: Parameters<Repository["createWorkspace"]>[0]) {
    return this.mutate((d) => {
      const ws = defaultWorkspace(input, input.id ?? randomUUID(), now());
      d.workspaces.push(ws);
      return ws;
    });
  }
  updateWorkspace(id: string, patch: Partial<Workspace>) {
    return this.mutate((d) => {
      const ws = d.workspaces.find((w) => w.id === id);
      if (!ws) throw new NotFoundError("Company not found");
      Object.assign(ws, patch, { id: ws.id });
      return ws;
    });
  }
  updateWorkspaceSettings(id: string, settings: Workspace["settings"]) {
    return this.mutate((d) => {
      const ws = d.workspaces.find((w) => w.id === id);
      if (!ws) throw new NotFoundError("Company not found");
      ws.settings = { ...ws.settings, ...settings };
      return ws;
    });
  }

  /* Generic rows */
  createGoogleAccount(input: NewGoogleAccount) {
    return this.mutate((d): GoogleAccountResult => {
      const linked = d.external_identities.find((i) => i.provider === "google" && i.subject === input.subject);
      if (linked) return { outcome: "existing", userId: linked.user_id, orgId: null };
      if (d.users.some((u) => u.email === input.email)) return { outcome: "email_taken", userId: null, orgId: null };
      const t = now();
      const userId = randomUUID();
      d.users.push({ id: userId, email: input.email, name: input.name, password_hash: null, is_platform_admin: false, email_verified_at: null, created_at: t, last_login_at: null });
      let orgId: string | null = null;
      if (input.company) {
        const ws = defaultWorkspace({ name: input.company.name, plan: "trial", subscription_status: "trialing", trial_ends_at: null, settings: input.company.settings }, randomUUID(), t);
        d.workspaces.push(ws);
        d.memberships.push({ id: randomUUID(), org_id: ws.id, user_id: userId, role: "owner", created_at: t });
        orgId = ws.id;
      }
      d.external_identities.push({ id: randomUUID(), user_id: userId, provider: "google", subject: input.subject, email: input.email, last_login_at: null, created_at: t });
      return { outcome: "created", userId, orgId };
    });
  }
  linkExternalIdentity(row: Parameters<Repository["linkExternalIdentity"]>[0]) {
    return this.mutate((d) => {
      if (d.external_identities.some((i) => i.provider === row.provider && (i.subject === row.subject || i.user_id === row.user_id))) return false;
      d.external_identities.push({ id: randomUUID(), last_login_at: null, created_at: now(), ...row });
      return true;
    });
  }
  claimAccountWithGoogle(row: Parameters<Repository["claimAccountWithGoogle"]>[0]) {
    return this.mutate((d) => {
      const user = d.users.find((u) => u.id === row.user_id);
      if (!user || d.external_identities.some((i) => i.provider === "google" && (i.subject === row.subject || i.user_id === row.user_id))) return false;
      const t = now();
      d.external_identities.push({ id: randomUUID(), provider: "google", last_login_at: null, created_at: t, ...row });
      if (!user.email_verified_at) {
        d.sessions = d.sessions.filter((s) => s.user_id !== user.id);
        for (const l of d.login_tokens) if (l.user_id === user.id) l.used_at ??= t;
        user.password_hash = null;
        user.email_verified_at = t;
      }
      return true;
    });
  }
  insertRow<K extends TableName>(table: K, row: NewRow<Tables[K]>) {
    return this.mutate((d) => {
      const t = now();
      const rec = { created_at: t, ...(table === "analysis_jobs" ? { updated_at: t } : {}), ...row, id: row.id ?? randomUUID() } as unknown as Tables[K];
      (d[table] as Tables[K][]).push(rec);
      return rec;
    });
  }
  insertRows<K extends TableName>(table: K, rows: NewRow<Tables[K]>[]) {
    if (!rows.length) return Promise.resolve([] as Tables[K][]);
    return this.mutate((d) => {
      const t = now();
      const recs = rows.map((row) => ({ created_at: t, ...(table === "analysis_jobs" ? { updated_at: t } : {}), ...row, id: row.id ?? randomUUID() }) as unknown as Tables[K]);
      (d[table] as Tables[K][]).push(...recs);
      return recs;
    });
  }
  updateRow<K extends TableName>(table: K, id: string, patch: Partial<Tables[K]>) {
    return this.mutate((d) => {
      const rec = (d[table] as Tables[K][]).find((r) => (r as { id: string }).id === id);
      if (!rec) throw new NotFoundError(`${table} row not found`);
      Object.assign(rec as object, patch, { id }, table === "analysis_jobs" ? { updated_at: now() } : {});
      return rec;
    });
  }
  getRow<K extends TableName>(table: K, id: string) {
    return this.query((d) => (d[table] as Tables[K][]).find((r) => (r as { id: string }).id === id) ?? null);
  }
  selectRows<K extends TableName>(table: K, q: RowQuery<Tables[K]> = {}) {
    return this.query((d) => applyQuery(d[table] as Tables[K][], q));
  }
  countRows<K extends TableName>(table: K, q: RowQuery<Tables[K]> = {}) {
    return this.query((d) => applyQuery(d[table] as Tables[K][], { ...q, limit: undefined }).length);
  }
  deleteRows<K extends TableName>(table: K, match: Partial<Tables[K]>) {
    return this.mutate((d) => {
      (d[table] as Tables[K][]) = (d[table] as Tables[K][]).filter((r) => !matches(r, match));
    });
  }

  claimNextJob(nowIso: string, leaseUntil: string, limits: Record<string, number>, defaultLimit: number) {
    return this.mutate((d) => {
      const paused = new Set(d.sales.filter((s) => s.analysis_paused).map((s) => s.id));
      const running = new Map<string, number>();
      for (const j of d.analysis_jobs) {
        if (j.status === "running" && (j.locked_until ?? "") > nowIso) running.set(j.org_id, (running.get(j.org_id) ?? 0) + 1);
      }
      const candidates = d.analysis_jobs
        .filter((j) => !paused.has(j.sale_id))
        .filter((j) => (j.status === "queued" && j.run_after <= nowIso) || (j.status === "running" && (j.locked_until ?? "") <= nowIso))
        .sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
      for (const job of candidates) {
        const limit = limits[job.org_id] ?? defaultLimit;
        if ((running.get(job.org_id) ?? 0) >= limit) continue;
        Object.assign(job, { status: "running", locked_until: leaseUntil, attempts: job.attempts + 1, updated_at: nowIso } satisfies Partial<AnalysisJob>);
        return job;
      }
      return null;
    });
  }

  /**
   * Leases are files created with O_EXCL in DATA_DIR/locks, so they also hold
   * across separate local processes sharing the data folder. (Taking over an
   * expired lease is best-effort here; production uses the Postgres function.)
   */
  async acquireLock(key: string, holder: string, ttlMs: number) {
    const dir = path.join(this.dataDir, "locks");
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, `${key.replace(/[^\w.-]/g, "_")}.lock`);
    const body = JSON.stringify({ holder, expiresAt: Date.now() + ttlMs });
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await fs.writeFile(file, body, { flag: "wx" });
        return true;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
        const current = JSON.parse(await fs.readFile(file, "utf8").catch(() => "{}")) as { holder?: string; expiresAt?: number };
        if (current.holder === holder) {
          await fs.writeFile(file, body);
          return true;
        }
        if ((current.expiresAt ?? 0) > Date.now()) return false;
        // Expired (its server is gone): remove it and try once more; a racing taker loses the O_EXCL create.
        await fs.rm(file, { force: true });
      }
    }
    return false;
  }
  async releaseLock(key: string, holder: string) {
    const file = path.join(this.dataDir, "locks", `${key.replace(/[^\w.-]/g, "_")}.lock`);
    const current = JSON.parse(await fs.readFile(file, "utf8").catch(() => "{}")) as { holder?: string };
    if (current.holder === holder) await fs.rm(file, { force: true });
  }

  reserveItemUsage(orgId: string, items: { itemId: string; saleId: string | null }[], opts: Parameters<Repository["reserveItemUsage"]>[2]) {
    // mutate() runs one change at a time, so check-and-reserve is atomic here.
    return this.mutate((d) => {
      const active = new Set(d.analysis_jobs.filter((j) => j.status === "queued" || j.status === "running").map((j) => j.item_id));
      d.item_usage = d.item_usage.filter((u) => !(u.org_id === orgId && u.status === "reserved" && u.reserved_at < opts.staleBefore && !active.has(u.item_id)));
      const mine = d.item_usage.filter((u) => u.org_id === orgId);
      const known = new Set(mine.map((u) => u.item_id));
      let freeUsed = mine.filter((u) => u.charge === "free").length;
      const out: Record<string, ItemUsageOutcome> = {};
      const t = now();
      for (const { itemId, saleId } of items) {
        if (known.has(itemId)) {
          out[itemId] ??= "existing";
          continue;
        }
        const charge = freeUsed < opts.freeLimit ? "free" : opts.paidCharge;
        if (!charge) {
          out[itemId] = "blocked";
          continue;
        }
        if (charge === "free") freeUsed += 1;
        d.item_usage.push({ id: randomUUID(), org_id: orgId, item_id: itemId, sale_id: saleId, status: "reserved", charge, reserved_at: t, counted_at: null, stripe_reported_at: null, created_at: t });
        known.add(itemId);
        out[itemId] = charge === "free" ? "free" : "paid";
      }
      return out;
    });
  }

  /* Sales */
  listSales(workspaceId: string) {
    return this.query((d) => d.sales.filter((s) => s.workspace_id === workspaceId).sort(byDesc("updated_at")));
  }
  getSale(workspaceId: string, saleId: string) {
    return this.query((d) => d.sales.find((s) => s.id === saleId && s.workspace_id === workspaceId) ?? null);
  }
  createSale(input: Parameters<Repository["createSale"]>[0]) {
    return this.mutate((d) => {
      const t = now();
      const sale: Sale = {
        id: randomUUID(),
        status: "active",
        is_demo: false,
        next_item_number: 1,
        created_at: t,
        updated_at: t,
        ...defaultSaleFields(),
        ...input,
      };
      d.sales.push(sale);
      return sale;
    });
  }
  updateSale(saleId: string, patch: Partial<Sale>) {
    return this.mutate((d) => {
      const sale = d.sales.find((s) => s.id === saleId);
      if (!sale) throw new NotFoundError("Sale not found");
      Object.assign(sale, patch, { id: sale.id, updated_at: now() });
      return sale;
    });
  }
  deleteSale(saleId: string) {
    return this.mutate((d) => {
      const itemIds = new Set(d.items.filter((i) => i.sale_id === saleId).map((i) => i.id));
      d.sales = d.sales.filter((s) => s.id !== saleId);
      d.items = d.items.filter((i) => i.sale_id !== saleId);
      d.item_photos = d.item_photos.filter((p) => p.sale_id !== saleId);
      d.comparables = d.comparables.filter((c) => !itemIds.has(c.item_id));
      d.ai_analysis_runs = d.ai_analysis_runs.filter((r) => !itemIds.has(r.item_id));
      d.pricing_runs = d.pricing_runs.filter((r) => !itemIds.has(r.item_id));
      d.item_revisions = d.item_revisions.filter((r) => !itemIds.has(r.item_id));
      d.activity_log = d.activity_log.filter((a) => a.sale_id !== saleId);
      d.exports = d.exports.filter((e) => e.sale_id !== saleId);
      d.analysis_jobs = d.analysis_jobs.filter((j) => j.sale_id !== saleId);
      d.item_sales = d.item_sales.filter((x) => x.sale_id !== saleId);
      d.bulk_lots = d.bulk_lots.filter((x) => x.sale_id !== saleId);
      d.import_photos = d.import_photos.filter((x) => x.sale_id !== saleId);
      d.rough_entries = d.rough_entries.filter((x) => x.sale_id !== saleId);
    });
  }

  /* Items */
  listWorkspaceItems(workspaceId: string) {
    return this.query((d) => d.items.filter((i) => i.workspace_id === workspaceId));
  }
  listItems(saleId: string) {
    return this.query((d) => d.items.filter((i) => i.sale_id === saleId).sort((a, b) => a.item_number - b.item_number));
  }
  getItem(itemId: string) {
    return this.query((d) => d.items.find((i) => i.id === itemId) ?? null);
  }
  createItem(input: NewItem) {
    return this.mutate((d) => {
      if (input.client_request_id) {
        const existing = d.items.find((i) => i.sale_id === input.sale_id && i.client_request_id === input.client_request_id);
        if (existing) return { item: existing, created: false };
      }
      const sale = d.sales.find((s) => s.id === input.sale_id);
      if (!sale) throw new NotFoundError("Sale not found");
      const number = sale.next_item_number;
      sale.next_item_number += 1;
      sale.updated_at = now();
      const item = defaultItemFields(input, number, randomUUID(), now());
      d.items.push(item);
      return { item, created: true };
    });
  }
  createItems(saleId: string, workspaceId: string, inputs: Omit<NewItem, "sale_id" | "workspace_id">[]) {
    return this.mutate((d) => {
      const sale = d.sales.find((s) => s.id === saleId && s.workspace_id === workspaceId);
      if (!sale) throw new NotFoundError("Sale not found");
      const t = now();
      const created = inputs.map((input) => {
        const item = defaultItemFields({ ...input, sale_id: saleId, workspace_id: workspaceId }, sale.next_item_number, randomUUID(), t);
        sale.next_item_number += 1;
        return item;
      });
      sale.updated_at = t;
      d.items.push(...created);
      return created;
    });
  }
  updateItems(itemIds: string[], patch: Partial<Item>) {
    const ids = new Set(itemIds);
    return this.mutate((d) => {
      const t = now();
      for (const item of d.items) if (ids.has(item.id)) Object.assign(item, patch, { id: item.id, updated_at: t });
    });
  }
  updateItemsEach(patches: { id: string; patch: Partial<Item> }[]) {
    const byId = new Map(patches.map((p) => [p.id, p.patch]));
    return this.mutate((d) => {
      const t = now();
      for (const item of d.items) {
        const patch = byId.get(item.id);
        if (patch) Object.assign(item, patch, { id: item.id, updated_at: t });
      }
    });
  }
  updateItem(itemId: string, patch: Partial<Item>) {
    return this.mutate((d) => {
      const item = d.items.find((i) => i.id === itemId);
      if (!item) throw new NotFoundError("Item not found");
      Object.assign(item, patch, { id: item.id, updated_at: now() });
      const sale = d.sales.find((s) => s.id === item.sale_id);
      if (sale) sale.updated_at = item.updated_at;
      return item;
    });
  }
  claimAnalysisRun(itemId: string, runId: string, startedAt: string, staleBefore: string) {
    return this.mutate((d) => {
      const item = d.items.find((i) => i.id === itemId);
      if (!item) throw new NotFoundError("Item not found");
      const inFlight = (item.ai_status === "queued" || item.ai_status === "running") && (item.analysis_started_at ?? "") >= staleBefore;
      if (inFlight || item.status === "approved") return null;
      Object.assign(item, {
        status: "analyzing",
        ai_status: "queued",
        ai_stage: "queued",
        ai_error: null,
        current_analysis_run_id: runId,
        analysis_started_at: startedAt,
        updated_at: now(),
      } satisfies Partial<Item>);
      return item;
    });
  }
  updateItemIfRun(itemId: string, runId: string, patch: Partial<Item>) {
    return this.mutate((d) => {
      const item = d.items.find((i) => i.id === itemId);
      if (!item || item.current_analysis_run_id !== runId) return null;
      Object.assign(item, patch, { id: item.id, updated_at: now() });
      return item;
    });
  }
  deleteItem(itemId: string) {
    return this.mutate((d) => {
      d.items = d.items.filter((i) => i.id !== itemId);
      d.analysis_jobs = d.analysis_jobs.filter((j) => j.item_id !== itemId);
      d.item_sales = d.item_sales.filter((x) => x.item_id !== itemId);
      d.item_photos = d.item_photos.filter((p) => p.item_id !== itemId);
      d.comparables = d.comparables.filter((c) => c.item_id !== itemId);
    });
  }

  /* Photos */
  listPhotos(itemId: string) {
    return this.query((d) => d.item_photos.filter((p) => p.item_id === itemId).sort(byPosition));
  }
  listSalePhotos(saleId: string) {
    return this.query((d) => d.item_photos.filter((p) => p.sale_id === saleId).sort(byPosition));
  }
  getPhoto(photoId: string) {
    return this.query((d) => d.item_photos.find((p) => p.id === photoId) ?? null);
  }
  addPhoto(photo: Parameters<Repository["addPhoto"]>[0], maxPhotos: number) {
    return this.mutate((d) => {
      const siblings = d.item_photos.filter((p) => p.item_id === photo.item_id);
      if (photo.client_upload_id) {
        const existing = siblings.find((p) => p.client_upload_id === photo.client_upload_id);
        if (existing) return { photo: existing, created: false };
      }
      if (siblings.length >= maxPhotos) throw new PhotoLimitError(`An item can have up to ${maxPhotos} photos.`);
      const rec: ItemPhoto = {
        ...photo,
        client_upload_id: photo.client_upload_id ?? null,
        id: photo.id ?? randomUUID(),
        position: photo.position ?? (siblings.length ? Math.max(...siblings.map((p) => p.position)) + 1 : 0),
        created_at: now(),
      };
      d.item_photos.push(rec);
      const item = d.items.find((i) => i.id === photo.item_id);
      if (item) {
        // Primary is always the first photo in order, regardless of upload completion order.
        const ordered = [...siblings, rec].sort(byPosition);
        item.primary_photo_id = ordered[0].id;
      }
      return { photo: rec, created: true };
    });
  }
  addPhotosBulk(photos: Parameters<Repository["addPhotosBulk"]>[0]) {
    return this.mutate((d) => {
      const t = now();
      const recs: ItemPhoto[] = photos.map((p, i) => ({ ...p, client_upload_id: p.client_upload_id ?? null, id: p.id ?? randomUUID(), position: p.position ?? i, created_at: t }));
      d.item_photos.push(...recs);
      const firstByItem = new Map<string, ItemPhoto>();
      for (const r of recs) if (!firstByItem.has(r.item_id) || r.position < firstByItem.get(r.item_id)!.position) firstByItem.set(r.item_id, r);
      for (const item of d.items) {
        const first = firstByItem.get(item.id);
        if (first && !item.primary_photo_id) item.primary_photo_id = first.id;
      }
      return recs;
    });
  }
  setPhotoPositions(itemId: string, orderedIds: string[]) {
    return this.mutate((d) => {
      orderedIds.forEach((id, index) => {
        const p = d.item_photos.find((x) => x.id === id && x.item_id === itemId);
        if (p) p.position = index;
      });
    });
  }
  deletePhoto(photoId: string) {
    return this.mutate((d) => {
      d.item_photos = d.item_photos.filter((p) => p.id !== photoId);
    });
  }

  /* Comparables */
  listComparables(itemId: string) {
    return this.query((d) => d.comparables.filter((c) => c.item_id === itemId).sort(byAsc("created_at")));
  }
  listWorkspaceComparables(workspaceId: string, filter: { sourceType?: Comparable["source_type"] }) {
    return this.query((d) => {
      const ids = new Set(d.items.filter((i) => i.workspace_id === workspaceId).map((i) => i.id));
      return d.comparables.filter((c) => ids.has(c.item_id) && (!filter.sourceType || c.source_type === filter.sourceType));
    });
  }
  listSaleComparables(saleId: string) {
    return this.query((d) => {
      const ids = new Set(d.items.filter((i) => i.sale_id === saleId).map((i) => i.id));
      return d.comparables.filter((c) => ids.has(c.item_id));
    });
  }
  addComparables(comps: Parameters<Repository["addComparables"]>[0]) {
    return this.mutate((d) => {
      const created: Comparable[] = [];
      for (const c of comps) {
        const refs = d.comparables.filter((x) => x.item_id === c.item_id).map((x) => x.ref_number);
        const rec: Comparable = { ...c, ref_number: refs.length ? Math.max(...refs) + 1 : 1, id: randomUUID(), created_at: now() };
        d.comparables.push(rec);
        created.push(rec);
      }
      return created;
    });
  }
  updateComparable(compId: string, patch: Partial<Comparable>) {
    return this.mutate((d) => {
      const c = d.comparables.find((x) => x.id === compId);
      if (!c) throw new NotFoundError("Comparable not found");
      Object.assign(c, patch, { id: c.id, item_id: c.item_id, ref_number: c.ref_number });
      return c;
    });
  }
  deleteComparable(compId: string) {
    return this.mutate((d) => {
      d.comparables = d.comparables.filter((c) => c.id !== compId);
    });
  }

  /* AI runs */
  insertAnalysisRun(run: Parameters<Repository["insertAnalysisRun"]>[0]) {
    return this.mutate((d) => {
      const rec: AnalysisRun = { ...run, id: run.id ?? randomUUID() };
      d.ai_analysis_runs.push(rec);
      return rec;
    });
  }
  updateAnalysisRun(id: string, patch: Partial<AnalysisRun>) {
    return this.mutate((d) => {
      const r = d.ai_analysis_runs.find((x) => x.id === id);
      if (!r) throw new NotFoundError("Run not found");
      Object.assign(r, patch, { id: r.id });
      return r;
    });
  }
  listAnalysisRuns(itemId: string) {
    return this.query((d) => d.ai_analysis_runs.filter((r) => r.item_id === itemId).sort(byDesc("started_at")));
  }
  insertPricingRun(run: Parameters<Repository["insertPricingRun"]>[0]) {
    return this.mutate((d) => {
      const rec: PricingRun = { ...run, id: randomUUID(), created_at: now() };
      d.pricing_runs.push(rec);
      return rec;
    });
  }
  listPricingRuns(itemId: string) {
    return this.query((d) => d.pricing_runs.filter((r) => r.item_id === itemId).sort(byDesc("created_at")));
  }

  /* History */
  insertRevisions(revs: Parameters<Repository["insertRevisions"]>[0]) {
    return this.mutate((d) => {
      const t = now();
      d.item_revisions.push(...revs.map((r) => ({ ...r, id: randomUUID(), created_at: t })));
    });
  }
  listRevisions(itemId: string) {
    return this.query((d) => d.item_revisions.filter((r) => r.item_id === itemId).sort(byDesc("created_at")));
  }
  logActivity(entry: Parameters<Repository["logActivity"]>[0]) {
    return this.mutate((d) => {
      d.activity_log.push({ ...entry, id: randomUUID(), created_at: now() });
    });
  }
  listActivity(filter: { saleId?: string; itemId?: string; limit?: number }) {
    return this.query((d) =>
      d.activity_log
        .filter((a) => (!filter.saleId || a.sale_id === filter.saleId) && (!filter.itemId || a.item_id === filter.itemId))
        .sort(byDesc("created_at"))
        .slice(0, filter.limit ?? 100),
    );
  }
  adminDataset(opts: { activityLimit?: number } = {}) {
    return this.query((d) => ({
      workspaces: d.workspaces,
      sales: d.sales,
      items: d.items,
      analysisRuns: d.ai_analysis_runs.map(({ output: _o, input_summary: _i, ...r }) => (void _o, void _i, r)),
      pricingRuns: d.pricing_runs.map((r) => ({ id: r.id, item_id: r.item_id, provider: r.provider, status: r.status, estimated_cost_usd: r.estimated_cost_usd, created_at: r.created_at })),
      activity: [...d.activity_log].sort(byDesc("created_at")).slice(0, opts.activityLimit ?? 500),
    }));
  }
  insertExport(rec: Parameters<Repository["insertExport"]>[0]) {
    return this.mutate((d) => {
      d.exports.push({ ...rec, id: randomUUID(), created_at: now() });
    });
  }
}

function byPosition(a: ItemPhoto, b: ItemPhoto) {
  return a.position - b.position || (a.created_at < b.created_at ? -1 : 1);
}

/** Bring older data files up to the current shape without losing anything. */
function upgrade(d: LocalData): LocalData {
  if (d.version === 7) return d;
  if (d.version === 6) return upgradeToV7(d);
  if (d.version === 5) return upgradeToV6(d);
  if (d.version === 4) {
    // v5: platform-admin grants, admin audit log, verified emails. Nothing existing changes.
    for (const t of TABLES) (d as unknown as Record<string, unknown[]>)[t] ??= [];
    for (const u of d.users) u.email_verified_at ??= null;
    d.version = 5;
    return upgradeToV6(d);
  }
  if (d.version !== 2 && d.version !== 3) upgradeToV2(d);
  // v4: companies, accounts, selling, queue and estimate fields. Existing data is kept.
  for (const t of TABLES) (d as unknown as Record<string, unknown[]>)[t] ??= [];
  for (const w of d.workspaces) Object.assign(w, { ...defaultWorkspace({ name: w.name }, w.id, w.created_at), ...w });
  for (const s of d.sales) {
    Object.assign(s, { ...defaultSaleFields(), ...s });
    for (const k of Object.keys(s)) if (k.startsWith("public_")) delete (s as unknown as Record<string, unknown>)[k];
  }
  for (const i of d.items) {
    const x = i as Item;
    x.represents_count ??= 1;
    x.assigned_to ??= null;
    x.sell_status ??= "available";
    x.quantity_sold ??= 0;
    x.hold ??= null;
    x.bulk_lot_id ??= null;
    x.editing_by ??= null;
    x.editing_at ??= null;
  }
  for (const u of d.users ?? []) u.email_verified_at ??= null;
  d.version = 5;
  return upgradeToV6(d);
}

/** v6: the per-item allowance. Existing analyzed items are carried over as counted (never reset, never charged). */
function upgradeToV6(d: LocalData): LocalData {
  d.item_usage ??= [];
  for (const u of d.item_usage) u.stripe_reported_at ??= null;
  const t = now();
  for (const row of backfillItemUsage(d)) d.item_usage.push({ id: randomUUID(), created_at: t, ...row });
  return upgradeToV7(d);
}

/** v7: linked sign-in identities. Nothing existing changes. */
function upgradeToV7(d: LocalData): LocalData {
  d.external_identities ??= [];
  d.pending_identities ??= [];
  d.version = 7;
  return d;
}

function upgradeToV2(d: LocalData): LocalData {
  for (const i of d.items) {
    const x = i as Partial<Item> & Item;
    x.ai_stage ??= null;
    x.analysis_photo_ids ??= null;
    x.analyzed_photo_ids ??= [];
    x.location ??= null;
    x.pricing_fingerprint ??= null;
    x.pricing_inputs ??= null;
    x.draft_price ??= null;
    x.approval_record ??= null;
  }
  for (const p of d.item_photos) p.client_upload_id ??= null;
  const counters = new Map<string, number>();
  for (const c of [...d.comparables].sort((a, b) => (a.created_at < b.created_at ? -1 : 1))) {
    if (typeof c.ref_number !== "number") {
      const n = (counters.get(c.item_id) ?? 0) + 1;
      counters.set(c.item_id, n);
      c.ref_number = n;
    }
  }
  for (const r of d.pricing_runs) {
    r.input_fingerprint ??= null;
    r.evidence ??= [];
  }
  d.version = 2;
  return d;
}

function matches<T>(row: T, match: Partial<T>) {
  return Object.entries(match).every(([k, v]) => (row as Record<string, unknown>)[k] === v);
}

function applyQuery<T>(rows: T[], q: RowQuery<T>): T[] {
  let out = rows.filter((r) => {
    const rec = r as Record<string, unknown>;
    if (q.match && !matches(r, q.match)) return false;
    if (q.in && !q.in.values.includes(rec[q.in.field] as string | number)) return false;
    if (q.gte && !((rec[q.gte.field] as string | number) >= q.gte.value)) return false;
    if (q.lt && !((rec[q.lt.field] as string | number) < q.lt.value)) return false;
    return true;
  });
  if (q.order) {
    const { field, ascending = true } = q.order;
    out = [...out].sort((a, b) => {
      const x = (a as Record<string, unknown>)[field] as string | number;
      const y = (b as Record<string, unknown>)[field] as string | number;
      return (x < y ? -1 : x > y ? 1 : 0) * (ascending ? 1 : -1);
    });
  }
  return q.limit ? out.slice(0, q.limit) : out;
}

function byDesc<K extends string>(key: K) {
  return (a: Record<K, string>, b: Record<K, string>) => (a[key] < b[key] ? 1 : a[key] > b[key] ? -1 : 0);
}
function byAsc<K extends string>(key: K) {
  return (a: Record<K, string>, b: Record<K, string>) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0);
}
