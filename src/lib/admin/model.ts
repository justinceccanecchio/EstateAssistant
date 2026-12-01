import type { ActivityEntry, AnalysisJob, AnalysisRun, Item, ItemSale, Membership, PricingRun, Role, Sale, User, Workspace } from "../types";

/**
 * The platform-admin dashboard's view of the data: REAL customer records
 * only. Demo companies, their (sample) users, sample projects/items and
 * offline test or fixture analyses are excluded from every total and list.
 * Pure functions, so the numbers can be checked directly against records.
 */

export interface AdminInput {
  workspaces: Workspace[];
  users: User[];
  memberships: Membership[];
  sales: Sale[];
  items: Item[];
  analysisRuns: Omit<AnalysisRun, "output" | "input_summary">[];
  pricingRuns: Pick<PricingRun, "id" | "item_id" | "provider" | "status" | "estimated_cost_usd" | "created_at">[];
  jobs: AnalysisJob[];
  itemSales: ItemSale[];
  activity: ActivityEntry[];
  /** Users who sign in with Google (Google vouches for that address; it isn't an emailed confirmation). */
  googleUserIds?: string[];
}

/** Analyses that didn't involve the real AI service: the offline test analyzer and seeded fixtures. */
export const NON_REAL_PROVIDERS = new Set(["mock", "demo_fixture", "rules", "ai_estimate"]);
export const ACTIVE_DAYS = 30;
export const ACTIVE_DEFINITION = `Signed in within the last ${ACTIVE_DAYS} days (based on the most recent sign-in; activity between sign-ins isn't tracked).`;

/** Platform revenue isn't reported here, so this states the payment setting rather than showing a total. */
export const revenueStatusMessage = (paymentsEnabled: boolean) =>
  paymentsEnabled
    ? "Payments are enabled. Revenue reporting is not yet available here. View payments and invoices in Stripe."
    : "Payments are currently disabled. Revenue reporting is not yet available here.";

/** Plain-language failure reasons. Raw error text is never shown (it can contain internal details). */
export const FAILURE_REASONS: Record<string, string> = {
  rate_limit: "AI service was busy (rate limited)",
  timeout: "AI service took too long",
  unavailable: "AI service unavailable or not configured",
  malformed: "AI response couldn't be read",
  no_photos: "No usable photos",
  refused: "AI declined to analyze the photos",
  unknown: "Other error",
};
export const reasonLabel = (code: string | null) => (code && FAILURE_REASONS[code]) || FAILURE_REASONS.unknown;

const r2 = (n: number) => Math.round(n * 100) / 100;
const inRange = (iso: string | null | undefined, from?: string, to?: string) => !!iso && (!from || iso.slice(0, 10) >= from) && (!to || iso.slice(0, 10) <= to);

export function realScope(input: AdminInput) {
  const demoOrgs = new Set(input.workspaces.filter((w) => w.is_demo).map((w) => w.id));
  const orgs = input.workspaces.filter((w) => !w.is_demo);
  const orgIds = new Set(orgs.map((w) => w.id));
  // A user whose only memberships are in demo companies is a sample user.
  const membershipsByUser = new Map<string, Membership[]>();
  for (const m of input.memberships) membershipsByUser.set(m.user_id, [...(membershipsByUser.get(m.user_id) ?? []), m]);
  const users = input.users.filter((u) => {
    const ms = membershipsByUser.get(u.id) ?? [];
    return !(ms.length && ms.every((m) => demoOrgs.has(m.org_id)));
  });
  const memberships = input.memberships.filter((m) => orgIds.has(m.org_id));
  const sales = input.sales.filter((s) => orgIds.has(s.workspace_id) && !s.is_demo);
  const saleIds = new Set(sales.map((s) => s.id));
  const items = input.items.filter((i) => saleIds.has(i.sale_id) && !i.is_demo);
  const itemIds = new Set(items.map((i) => i.id));
  const runs = input.analysisRuns.filter((r) => itemIds.has(r.item_id) && !NON_REAL_PROVIDERS.has(r.provider));
  const pricingRuns = input.pricingRuns.filter((r) => itemIds.has(r.item_id) && !NON_REAL_PROVIDERS.has(r.provider));
  const jobs = input.jobs.filter((j) => itemIds.has(j.item_id));
  const itemSales = input.itemSales.filter((s) => saleIds.has(s.sale_id) && !s.voided_at);
  const activity = input.activity.filter((a) => orgIds.has(a.workspace_id) && (!a.sale_id || saleIds.has(a.sale_id)));
  const itemToOrg = new Map(items.map((i) => [i.id, i.workspace_id]));
  return {
    googleUserIds: input.googleUserIds ?? [], orgs, orgIds, users, memberships, sales, items, runs, pricingRuns, jobs, itemSales, activity, itemToOrg };
}
export type RealScope = ReturnType<typeof realScope>;

export function analysisStats(scope: Pick<RealScope, "runs" | "pricingRuns" | "jobs">, filter: { from?: string; to?: string; orgOf?: (itemId: string) => string | undefined; org?: string } = {}) {
  const keep = (itemId: string, iso: string | null) => (!filter.org || filter.orgOf?.(itemId) === filter.org) && (!filter.from && !filter.to ? true : inRange(iso, filter.from, filter.to));
  const runs = scope.runs.filter((r) => r.operation === "item_analysis" && keep(r.item_id, r.completed_at ?? r.started_at));
  const pricing = scope.pricingRuns.filter((r) => keep(r.item_id, r.created_at));
  const succeeded = runs.filter((r) => r.status === "succeeded");
  const failed = runs.filter((r) => r.status === "failed" && r.error_code !== "canceled" && r.error_code !== "free_items_used");
  const costed = [...runs, ...pricing].filter((r) => r.estimated_cost_usd != null);
  const reasons = new Map<string, number>();
  for (const r of failed) reasons.set(reasonLabel(r.error_code), (reasons.get(reasonLabel(r.error_code)) ?? 0) + 1);
  return {
    analyzedItems: new Set(succeeded.map((r) => r.item_id)).size,
    succeededRuns: succeeded.length,
    failedRuns: failed.length,
    pending: scope.jobs.filter((j) => (j.status === "queued" || j.status === "running") && (!filter.org || filter.orgOf?.(j.item_id) === filter.org)).length,
    estimatedCostUsd: r2(costed.reduce((s, r) => s + (r.estimated_cost_usd ?? 0), 0)),
    runsWithoutCost: runs.length + pricing.length - costed.length,
    reasons: [...reasons.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
  };
}

export function overview(scope: RealScope, now = Date.now()) {
  const activeSince = new Date(now - ACTIVE_DAYS * 86_400_000).toISOString();
  return {
    businesses: scope.orgs.length,
    registeredUsers: scope.users.length,
    activeUsers: scope.users.filter((u) => (u.last_login_at ?? "") >= activeSince).length,
    projects: scope.sales.length,
    items: scope.items.length,
    ai: analysisStats(scope),
    recentActivity: scope.activity.slice(0, 15),
  };
}

export interface BusinessRow {
  id: string;
  name: string;
  ownerEmail: string | null;
  createdAt: string;
  members: number;
  projects: number;
  items: number;
  latestActivity: string | null;
}

export function businessRows(scope: RealScope, input: Pick<AdminInput, "users">): BusinessRow[] {
  const users = new Map(input.users.map((u) => [u.id, u]));
  return scope.orgs
    .map((w) => {
      const ms = scope.memberships.filter((m) => m.org_id === w.id);
      const owner = ms.find((m) => m.role === "owner");
      const sales = scope.sales.filter((s) => s.workspace_id === w.id);
      const latest = scope.activity.find((a) => a.workspace_id === w.id)?.created_at ?? null; // activity is newest-first
      return {
        id: w.id,
        name: w.name,
        ownerEmail: owner ? (users.get(owner.user_id)?.email ?? null) : null,
        createdAt: w.created_at,
        members: ms.length,
        projects: sales.length,
        items: scope.items.filter((i) => i.workspace_id === w.id).length,
        latestActivity: latest,
      };
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export interface UserRow {
  id: string;
  name: string;
  email: string;
  companies: { id: string; name: string; role: Role }[];
  createdAt: string;
  lastLoginAt: string | null;
  /** Confirmed by a link delivered by email: the only confirmation that counts for admin access. */
  emailVerified: boolean;
  /** Signs in with Google. Separate from emailVerified. */
  googleSignIn: boolean;
  active: boolean;
}

export function userRows(scope: RealScope, now = Date.now()): UserRow[] {
  const orgs = new Map(scope.orgs.map((w) => [w.id, w]));
  const activeSince = new Date(now - ACTIVE_DAYS * 86_400_000).toISOString();
  const googleUsers = new Set(scope.googleUserIds ?? []);
  return scope.users
    .map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      companies: scope.memberships.filter((m) => m.user_id === u.id && orgs.has(m.org_id)).map((m) => ({ id: m.org_id, name: orgs.get(m.org_id)!.name, role: m.role })),
      createdAt: u.created_at,
      lastLoginAt: u.last_login_at,
      emailVerified: Boolean(u.email_verified_at),
      googleSignIn: googleUsers.has(u.id),
      active: (u.last_login_at ?? "") >= activeSince,
    }))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export interface ProjectRow {
  id: string;
  name: string;
  companyId: string;
  company: string;
  status: Sale["status"];
  createdAt: string;
  updatedAt: string;
  items: number;
  analyzed: number;
  approved: number;
  failed: number;
}

export function projectRows(scope: RealScope): ProjectRow[] {
  const orgs = new Map(scope.orgs.map((w) => [w.id, w.name]));
  return scope.sales
    .map((s) => {
      const items = scope.items.filter((i) => i.sale_id === s.id);
      return {
        id: s.id,
        name: s.name,
        companyId: s.workspace_id,
        company: orgs.get(s.workspace_id) ?? "",
        status: s.status,
        createdAt: s.created_at,
        updatedAt: s.updated_at,
        items: items.length,
        analyzed: items.filter((i) => i.ai_status === "succeeded" || !!i.ai_draft).length,
        approved: items.filter((i) => i.status === "approved").length,
        failed: items.filter((i) => i.status === "error").length,
      };
    })
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

export interface ListQuery {
  q?: string;
  from?: string;
  to?: string;
  page?: number;
}

export function matches(q: string | undefined, ...fields: (string | null | undefined)[]) {
  const needle = q?.trim().toLowerCase();
  return !needle || fields.some((f) => f?.toLowerCase().includes(needle));
}

export { inRange };

export const PAGE_SIZE = 25;
export function paginate<T>(rows: T[], page = 1, size = PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(Math.max(1, page), pages);
  return { rows: rows.slice((p - 1) * size, p * size), page: p, pages, total: rows.length };
}
