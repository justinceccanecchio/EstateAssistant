import type { Role } from "../types";

/**
 * What each role may do. Enforced on the server (API routes and services);
 * the UI hides controls a role can't use.
 */
export type Permission =
  | "view"
  | "capture" // create items, add photos, run analysis, label/quantity/room
  | "sell" // sale-day selling and holds
  | "edit_items" // full item editing
  | "price" // comparables, suggestions, draft prices
  | "approve"
  | "estimates" // estimates and client reports
  | "manage_sales" // create/edit sales, bulk actions, leftovers, settlement
  | "delete_sales"
  | "members"
  | "company_settings"
  | "billing";

const ALL: Role[] = ["owner", "admin", "pricer", "staff"];
const PRICERS: Role[] = ["owner", "admin", "pricer"];
const ADMINS: Role[] = ["owner", "admin"];

const MATRIX: Record<Permission, Role[]> = {
  view: ALL,
  capture: ALL,
  sell: ALL,
  edit_items: PRICERS,
  price: PRICERS,
  approve: PRICERS,
  estimates: PRICERS,
  manage_sales: PRICERS,
  delete_sales: ADMINS,
  members: ADMINS,
  company_settings: ADMINS,
  billing: ["owner"],
};

export function can(role: Role, permission: Permission): boolean {
  return MATRIX[permission].includes(role);
}

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  pricer: "Pricer",
  staff: "Staff",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  owner: "Billing, team and everything else",
  admin: "Team and all sales",
  pricer: "Capture, review, price and approve",
  staff: "Capture items and sell on sale day (no pricing)",
};

/** Fields staff may change on an item (capture-level fields only). */
export const STAFF_ITEM_FIELDS = new Set(["quick_label", "quantity", "location", "operator_notes"]);
