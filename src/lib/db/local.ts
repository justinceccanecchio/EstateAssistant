import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { ActivityEntry, AnalysisRun, Comparable, ExportRecord, Item, ItemPhoto, ItemRevision, PricingRun, Sale, Workspace } from "../types";
import { defaultItemFields, NotFoundError, type NewItem, type Repository } from "./repository";
import { DEFAULT_WORKSPACE_ID, DEFAULT_WORKSPACE_NAME } from "../auth/context";

interface LocalData {
  version: 1;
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

function emptyData(): LocalData {
  return {
    version: 1,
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
      const data = JSON.parse(await fs.readFile(this.file, "utf8")) as LocalData;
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

  /* Workspaces */
  getWorkspace(id: string) {
    return this.mutate((d) => {
      let ws = d.workspaces.find((w) => w.id === id);
      if (!ws) {
        ws = { id, name: id === DEFAULT_WORKSPACE_ID ? DEFAULT_WORKSPACE_NAME : "Workspace", settings: {}, created_at: now() };
        d.workspaces.push(ws);
      }
      return ws;
    });
  }
  updateWorkspaceSettings(id: string, settings: Workspace["settings"]) {
    return this.mutate((d) => {
      let ws = d.workspaces.find((w) => w.id === id);
      if (!ws) {
        ws = { id, name: DEFAULT_WORKSPACE_NAME, settings: {}, created_at: now() };
        d.workspaces.push(ws);
      }
      ws.settings = { ...ws.settings, ...settings };
      return ws;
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
  deleteItem(itemId: string) {
    return this.mutate((d) => {
      d.items = d.items.filter((i) => i.id !== itemId);
      d.item_photos = d.item_photos.filter((p) => p.item_id !== itemId);
      d.comparables = d.comparables.filter((c) => c.item_id !== itemId);
    });
  }

  /* Photos */
  listPhotos(itemId: string) {
    return this.query((d) => d.item_photos.filter((p) => p.item_id === itemId).sort((a, b) => a.position - b.position));
  }
  listSalePhotos(saleId: string) {
    return this.query((d) => d.item_photos.filter((p) => p.sale_id === saleId).sort((a, b) => a.position - b.position));
  }
  getPhoto(photoId: string) {
    return this.query((d) => d.item_photos.find((p) => p.id === photoId) ?? null);
  }
  addPhoto(photo: Parameters<Repository["addPhoto"]>[0]) {
    return this.mutate((d) => {
      const siblings = d.item_photos.filter((p) => p.item_id === photo.item_id);
      const rec: ItemPhoto = {
        ...photo,
        id: photo.id ?? randomUUID(),
        position: photo.position ?? (siblings.length ? Math.max(...siblings.map((p) => p.position)) + 1 : 0),
        created_at: now(),
      };
      d.item_photos.push(rec);
      const item = d.items.find((i) => i.id === photo.item_id);
      if (item && !item.primary_photo_id) item.primary_photo_id = rec.id;
      return rec;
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
  listSaleComparables(saleId: string) {
    return this.query((d) => {
      const ids = new Set(d.items.filter((i) => i.sale_id === saleId).map((i) => i.id));
      return d.comparables.filter((c) => ids.has(c.item_id));
    });
  }
  addComparables(comps: Parameters<Repository["addComparables"]>[0]) {
    return this.mutate((d) => {
      const created = comps.map((c) => ({ ...c, id: randomUUID(), created_at: now() }));
      d.comparables.push(...created);
      return created;
    });
  }
  updateComparable(compId: string, patch: Partial<Comparable>) {
    return this.mutate((d) => {
      const c = d.comparables.find((x) => x.id === compId);
      if (!c) throw new NotFoundError("Comparable not found");
      Object.assign(c, patch, { id: c.id });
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
  insertExport(rec: Parameters<Repository["insertExport"]>[0]) {
    return this.mutate((d) => {
      d.exports.push({ ...rec, id: randomUUID(), created_at: now() });
    });
  }
}

function byDesc<K extends string>(key: K) {
  return (a: Record<K, string>, b: Record<K, string>) => (a[key] < b[key] ? 1 : a[key] > b[key] ? -1 : 0);
}
function byAsc<K extends string>(key: K) {
  return (a: Record<K, string>, b: Record<K, string>) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0);
}
