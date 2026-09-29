import { CONDITION_LABELS, FUNCTIONAL_LABELS, itemNumber } from "./format";
import { isPricingStale } from "./pricing/fingerprint";
import { STATUS_LABELS } from "./status";
import type { Comparable, Item, Sale } from "./types";

type Cell = string | number | boolean | null | undefined;

/** Escape one CSV cell. Guards against spreadsheet formula injection in text cells. */
export function csvCell(value: Cell): string {
  if (value == null) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  let s = value;
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(rows: Cell[][]): string {
  // BOM so Excel opens UTF-8 correctly.
  return "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export const INVENTORY_COLUMNS = [
  "Item Number",
  "Title",
  "Category",
  "Description",
  "Brand",
  "Model",
  "Material",
  "Dimensions",
  "Quantity",
  "Grouped Item",
  "Room",
  "Condition",
  "Functional Status",
  "Suggested Low",
  "Suggested High",
  "AI Suggested Price",
  "Approved Price",
  "Operator Changed Price",
  "Price Basis",
  "Suggestion Outdated",
  "Evidence Quality",
  "Status",
  "Specialist Review",
  "Operator Notes",
  "Comparables Used",
  "Comparable Details",
  "Approved At",
  "Item ID",
] as const;

export function describeComparable(c: Comparable): string {
  const kind = c.price_type === "sold" ? "SOLD" : c.price_type === "asking" ? "ASKING" : "UNKNOWN TYPE";
  const extras = [
    c.shipping != null ? `+${c.shipping} shipping` : null,
    c.buyer_premium != null ? `+${c.buyer_premium} premium` : null,
  ].filter(Boolean);
  return [
    `C${c.ref_number}`,
    `${c.source_name}${c.source_type === "demo_fixture" ? " [DEMO]" : ""}`,
    kind,
    c.price != null ? `${c.currency === "USD" ? "$" : `${c.currency} `}${c.price}${extras.length ? ` (${extras.join(", ")})` : ""}` : "no price",
    `"${c.title}"`,
    c.url ?? null,
  ]
    .filter(Boolean)
    .join(" | ");
}

export function buildInventoryCsv(sale: Pick<Sale, "name">, items: Item[], comparables: Comparable[]): string {
  void sale;
  const allByItem = new Map<string, Comparable[]>();
  for (const c of comparables) allByItem.set(c.item_id, [...(allByItem.get(c.item_id) ?? []), c]);
  const compsByItem = new Map<string, Comparable[]>();
  for (const [id, list] of allByItem) compsByItem.set(id, list.filter((c) => c.included).sort((a, b) => a.ref_number - b.ref_number));
  const rows: Cell[][] = [[...INVENTORY_COLUMNS]];
  for (const i of [...items].sort((a, b) => a.item_number - b.item_number)) {
    const comps = compsByItem.get(i.id) ?? [];
    rows.push([
      itemNumber(i.item_number),
      i.title ?? i.quick_label ?? "",
      i.category,
      i.description,
      i.brand,
      i.model,
      i.material,
      i.dimensions,
      i.quantity,
      i.is_group,
      i.location,
      CONDITION_LABELS[i.condition],
      FUNCTIONAL_LABELS[i.functional_status],
      i.suggested_low,
      i.suggested_high,
      i.suggested_tag_price,
      i.approved_price,
      i.price_changed_by_operator,
      i.approval_record ? (i.approval_record.price_basis === "operator" ? "Operator-set" : "Suggestion") : null,
      isPricingStale(i, allByItem.get(i.id) ?? []),
      i.evidence_quality,
      STATUS_LABELS[i.status],
      i.specialist_review,
      i.operator_notes,
      comps.length,
      comps.map(describeComparable).join(" || "),
      i.approved_at,
      i.id,
    ]);
  }
  return toCsv(rows);
}

export function csvFilename(saleName: string, suffix = "inventory") {
  const slug = saleName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "sale";
  return `${slug}-${suffix}-${new Date().toISOString().slice(0, 10)}.csv`;
}
