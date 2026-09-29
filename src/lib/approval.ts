import type { Item } from "./types";

/**
 * One approval policy for every entry point (item page, phone bar, batch
 * review, keyboard shortcut) and the API. The server re-evaluates it, so
 * the UI cannot skip a required acknowledgement.
 *
 *  - "block": approval is impossible until fixed.
 *  - "ack":   an uncertainty the operator must resolve or explicitly accept.
 *  - "info":  shown for honesty (e.g. operator-set price); never blocks.
 */
export type ApprovalCheckId = "analyzing" | "title" | "price" | "missing_info" | "specialist" | "outdated_price" | "operator_price";

export interface ApprovalCheck {
  id: ApprovalCheckId;
  kind: "block" | "ack" | "info";
  label: string;
  /** Text for the acknowledgement checkbox. */
  ackLabel?: string;
  detail?: string[];
}

type ItemForApproval = Pick<Item, "status" | "title" | "quick_label" | "missing_information" | "specialist_review" | "specialist_review_reason" | "suggested_tag_price">;

export function parsePrice(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) && n >= 0 && n <= 10_000_000 && String(value).trim() !== "" ? Math.round(n * 100) / 100 : null;
}

export function approvalChecks(item: ItemForApproval, opts: { price: number | null; pricingStale: boolean }): ApprovalCheck[] {
  const checks: ApprovalCheck[] = [];
  if (item.status === "analyzing") checks.push({ id: "analyzing", kind: "block", label: "Analysis is still running." });
  if (!item.title?.trim() && !item.quick_label?.trim()) checks.push({ id: "title", kind: "block", label: "Add a title." });
  if (opts.price == null) checks.push({ id: "price", kind: "block", label: "Enter the tag price." });

  if (item.missing_information.length) {
    checks.push({
      id: "missing_info",
      kind: "ack",
      label: `${item.missing_information.length} unresolved check${item.missing_information.length === 1 ? "" : "s"}`,
      detail: item.missing_information,
      ackLabel: "I've looked at these, or I'm pricing without them",
    });
  }
  if (item.specialist_review) {
    checks.push({
      id: "specialist",
      kind: "ack",
      label: "Specialist review recommended",
      detail: item.specialist_review_reason ? [item.specialist_review_reason] : undefined,
      ackLabel: "Approve with my own judgment",
    });
  }
  if (opts.pricingStale && item.suggested_tag_price != null) {
    checks.push({
      id: "outdated_price",
      kind: "ack",
      label: "The price suggestion is out of date",
      ackLabel: "I'm setting this price myself",
    });
  }
  const suggestionUsable = item.suggested_tag_price != null && !opts.pricingStale;
  if (opts.price != null && (!suggestionUsable || opts.price !== item.suggested_tag_price)) {
    checks.push({ id: "operator_price", kind: "info", label: "Operator-set price" });
  }
  return checks;
}

export function blockingChecks(checks: ApprovalCheck[]) {
  return checks.filter((c) => c.kind === "block");
}

export function missingAcknowledgements(checks: ApprovalCheck[], acknowledged: string[]) {
  return checks.filter((c) => c.kind === "ack" && !acknowledged.includes(c.id));
}
