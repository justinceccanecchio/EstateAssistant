import { DEFAULT_ASSUMPTIONS, DEFAULT_COMMISSION_PCT } from "@/config/estimates";
import { DEFAULT_WORKSPACE_ID, DEFAULT_WORKSPACE_NAME } from "../auth/constants";
import { hashPassword, newToken } from "../auth/crypto";
import type { Item, ItemSale, Role } from "../types";
import { CATALOG, catalogComps, catalogFields, catalogPhotos, type CatalogEntry, type DemoStatus } from "./demo-catalog";
import type { NewItem, NewRow, Repository } from "./repository";

/**
 * Demo company: "Heritage Estate Services (demo)" with three demo users, a
 * finished sale with sold history (so "Your past sales" comparables and
 * sell-through have something to learn from), a large 2,000-item sale for
 * trying bulk tools, and a walkthrough estimate. Everything is DEMO data:
 * titles are generic, prices are illustrative, and nothing here is market
 * evidence.
 */
export const DEMO_USERS: { email: string; name: string; role: Role }[] = [
  { email: "owner@heritage-demo.test", name: "Dana Whitfield (demo)", role: "owner" },
  { email: "pricer@heritage-demo.test", name: "Marco Ruiz (demo)", role: "pricer" },
  { email: "staff@heritage-demo.test", name: "Priya Shah (demo)", role: "staff" },
];

/** Small deterministic PRNG so the demo looks the same every time. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/**
 * Create items from the catalog with photos, descriptions, open checks and
 * demo comparables, so the review screens have something real-looking to show.
 */
async function createCatalogItems(repo: Repository, saleId: string, rows: { entry: CatalogEntry; status: DemoStatus; key: string; represents?: number }[], r: () => number) {
  const when = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const built = rows.map((row) => ({ row, ...catalogFields(row.entry, r, row.status, when) }));
  const items = await createInChunks(
    repo,
    saleId,
    built.map(({ row, fields }) => ({ client_request_id: row.key, quick_label: row.entry.title.toLowerCase(), is_demo: true, represents_count: row.represents, fields })),
  );
  // Every item gets its main picture; about a third also get close-ups.
  const photos = items.flatMap((item, i) => catalogPhotos(built[i].row.entry, item, i % 3 === 0 || built[i].row.status === "needs_review"));
  for (let i = 0; i < photos.length; i += 1000) await repo.addPhotosBulk(photos.slice(i, i + 1000));
  const comps = items.flatMap((item, i) => (built[i].row.status === "draft" ? [] : catalogComps(built[i].row.entry, item.id, built[i].tag, r)));
  for (let i = 0; i < comps.length; i += 1500) await repo.addComparables(comps.slice(i, i + 1500));
  return items;
}

async function createInChunks(repo: Repository, saleId: string, inputs: Omit<NewItem, "sale_id" | "workspace_id">[]) {
  const out: Item[] = [];
  for (let i = 0; i < inputs.length; i += 500) out.push(...(await repo.createItems(saleId, DEFAULT_WORKSPACE_ID, inputs.slice(i, i + 500))));
  return out;
}

async function seedPastSale(repo: Repository, sellerId: string) {
  const r = rng(7);
  const sale = await repo.createSale({
    workspace_id: DEFAULT_WORKSPACE_ID,
    name: "Birchwood Lane Estate (completed)",
    address: "22 Birchwood Lane",
    city: "Springfield",
    state: "IL",
    zip: "62711",
    start_date: day(-40),
    end_date: day(-38),
    notes: "DEMO DATA — a finished sale with sold history, so estimates and comparables can learn from it.",
    is_demo: true,
    status: "completed",
    client_name: "The Hartley family (demo)",
  });
  const items = await createCatalogItems(repo, sale.id, Array.from({ length: 180 }, (_, i) => ({ entry: CATALOG[i % CATALOG.length], status: "approved" as const, key: `demo-past-${i}` })), r);
  const sales: NewRow<ItemSale>[] = [];
  const soldIds: string[] = [];
  for (const item of items) {
    const st = 0.55 + (item.category === "Tools & Hardware" || item.category === "Kitchen & Dining" ? 0.3 : 0.15);
    if (r() > st) continue;
    const x = r();
    const saleDay = x < 0.55 ? 1 : x < 0.83 ? 2 : 3;
    const discount = [0, 25, 50][saleDay - 1];
    const list = item.approved_price!;
    sales.push({
      org_id: DEFAULT_WORKSPACE_ID,
      sale_id: sale.id,
      item_id: item.id,
      quantity: 1,
      list_price: list,
      sold_price: Math.round(list * (1 - discount / 100) * 100) / 100,
      discount_pct: discount,
      payment_method: r() > 0.4 ? "card" : "cash",
      sale_day: saleDay,
      sold_by: sellerId,
      sold_at: new Date(Date.now() - (41 - saleDay) * 86_400_000).toISOString(),
      voided_at: null,
    });
    soldIds.push(item.id);
  }
  await repo.insertRows("item_sales", sales);
  await repo.updateItems(soldIds, { sell_status: "sold", quantity_sold: 1 });
  const unsold = items.filter((i) => !soldIds.includes(i.id)).map((i) => i.id);
  const lot = await repo.insertRow("bulk_lots", {
    org_id: DEFAULT_WORKSPACE_ID,
    sale_id: sale.id,
    name: "Leftovers buyout",
    item_ids: unsold,
    disposition: "buyout",
    buyer: "Second Chance Resale (demo)",
    amount: 400,
    status: "closed",
    notes: "DEMO",
    closed_at: new Date(Date.now() - 37 * 86_400_000).toISOString(),
  });
  await repo.updateItems(unsold, { sell_status: "bought_out", bulk_lot_id: lot.id });
}

async function seedLargeSale(repo: Repository, staffId: string) {
  const r = rng(42);
  const sale = await repo.createSale({
    workspace_id: DEFAULT_WORKSPACE_ID,
    name: "Whitmore Manor Estate (large demo)",
    address: "1 Whitmore Drive",
    city: "Springfield",
    state: "IL",
    zip: "62702",
    start_date: day(18),
    end_date: day(20),
    notes: "DEMO DATA — a 2,000-item sale for trying bulk actions, the analysis queue and estimates. Pictures are illustrations and comparables are fixtures; prices are illustrative.",
    is_demo: true,
    client_name: "Estate of R. Whitmore (demo)",
  });
  const rows = Array.from({ length: 2000 }, (_, i) => {
    const entry = CATALOG[Math.floor(r() * CATALOG.length)];
    const x = r();
    const status: DemoStatus = x < 0.45 ? "approved" : x < 0.6 ? "ready" : x < 0.8 ? "needs_review" : "draft";
    return { entry, status, key: `demo-large-${i}` };
  });
  await createCatalogItems(repo, sale.id, rows, r);
  await repo.updateSale(sale.id, { room_assignments: { Garage: staffId, Kitchen: staffId } });
}

async function seedWalkthrough(repo: Repository) {
  const sale = await repo.createSale({
    workspace_id: DEFAULT_WORKSPACE_ID,
    name: "Elm Court walkthrough (demo)",
    address: "9 Elm Court",
    city: "Springfield",
    state: "IL",
    zip: "62704",
    start_date: null,
    end_date: null,
    notes: "DEMO DATA — a quick walkthrough estimate for a prospective client.",
    is_demo: true,
    mode: "walkthrough",
    client_name: "M. Alvarez (demo)",
  });
  const r = rng(3);
  const byTitle = (t: string) => CATALOG.find((e) => e.title.startsWith(t))!;
  await createCatalogItems(
    repo,
    sale.id,
    [
      { entry: byTitle("Oak dining table"), status: "ready", key: "demo-walk-0" },
      { entry: byTitle("Mahogany china cabinet"), status: "ready", key: "demo-walk-1" },
      { entry: byTitle("Oil painting"), status: "needs_review", key: "demo-walk-2" },
      { entry: { ...byTitle("Box lot of kitchen utensils"), title: "Kitchen contents (about 60 pieces)", description: "Cabinets of everyday kitchenware: pots, pans, utensils, small appliances and dishes.", low: 3, high: 6 }, status: "ready", key: "demo-walk-3", represents: 60 },
      { entry: { ...byTitle("Box lot of hand tools"), title: "Garage tools (about 45 pieces)", description: "Pegboard and bench of hand and power tools.", low: 5, high: 12 }, status: "ready", key: "demo-walk-4", represents: 45 },
    ],
    r,
  );
  await repo.insertRows("rough_entries", [
    { org_id: DEFAULT_WORKSPACE_ID, sale_id: sale.id, room: "Basement", category: "Collectibles", description: "Shelves of holiday decor and collectibles", count: 80, low_each: 2, high_each: 10 },
    { org_id: DEFAULT_WORKSPACE_ID, sale_id: sale.id, room: "Bedroom", category: "Clothing & Accessories", description: "Closets of clothing", count: 120, low_each: 2, high_each: 8 },
  ]);
}

const DEMO_VERSION = 2;

/**
 * Create the demo company, users and sales. Each step is skipped if already
 * done, so this also upgrades local data created before companies existed.
 */
export async function seedDemoCompany(repo: Repository) {
  let created = false;
  const settings = { commission_pct: DEFAULT_COMMISSION_PCT, default_fees: [{ label: "Advertising", amount: 150 }], assumptions: DEFAULT_ASSUMPTIONS };
  const demoFields = {
    name: DEFAULT_WORKSPACE_NAME,
    plan: "business" as const,
    subscription_status: "active" as const,
    is_demo: true,
    current_period_start: new Date(Date.now() - 10 * 86_400_000).toISOString(),
    current_period_end: new Date(Date.now() + 20 * 86_400_000).toISOString(),
  };
  const existing = await repo.getWorkspace(DEFAULT_WORKSPACE_ID);
  if (!existing) {
    await repo.createWorkspace({ id: DEFAULT_WORKSPACE_ID, ...demoFields, settings });
    created = true;
  } else if (!existing.is_demo) {
    await repo.updateWorkspace(DEFAULT_WORKSPACE_ID, demoFields);
    await repo.updateWorkspaceSettings(DEFAULT_WORKSPACE_ID, { ...settings, ...existing.settings });
  }

  const users = [];
  for (const u of DEMO_USERS) {
    let [user] = await repo.selectRows("users", { match: { email: u.email }, limit: 1 });
    if (!user) {
      // Demo users have random passwords: they sign in with the demo button (local demo mode only).
      user = await repo.insertRow("users", { email: u.email, name: u.name, password_hash: await hashPassword(newToken()), is_platform_admin: false, email_verified_at: null, last_login_at: null });
      await repo.insertRow("memberships", { org_id: DEFAULT_WORKSPACE_ID, user_id: user.id, role: u.role });
      created = true;
    }
    users.push(user);
  }

  // Newer demo data (pictures, descriptions, comparables) replaces older demo sales.
  const DEMO_SALES = ["Birchwood Lane Estate (completed)", "Whitmore Manor Estate (large demo)", "Elm Court walkthrough (demo)"];
  const current = await repo.getWorkspace(DEFAULT_WORKSPACE_ID);
  if ((current?.settings.demo_version ?? 1) < DEMO_VERSION) {
    for (const sale of await repo.listSales(DEFAULT_WORKSPACE_ID)) if (sale.is_demo && DEMO_SALES.includes(sale.name)) await repo.deleteSale(sale.id);
    await repo.updateWorkspaceSettings(DEFAULT_WORKSPACE_ID, { demo_version: DEMO_VERSION });
  }
  const names = new Set((await repo.listSales(DEFAULT_WORKSPACE_ID)).map((s) => s.name));
  if (!names.has("Maple Street Estate Sale")) {
    const { seedDemoSale } = await import("./seed");
    await seedDemoSale(repo);
  }
  if (!names.has("Birchwood Lane Estate (completed)")) await seedPastSale(repo, users[2].id);
  if (!names.has("Whitmore Manor Estate (large demo)")) await seedLargeSale(repo, users[2].id);
  if (!names.has("Elm Court walkthrough (demo)")) await seedWalkthrough(repo);
  return created;
}
