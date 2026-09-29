import { median } from "./pricing/engine";
import { isActionable } from "./status";
import type { Item } from "./types";

export interface SaleStats {
  total: number;
  draft: number;
  analyzing: number;
  /** Items waiting on the operator — exactly the batch-review queue (drafts, needs review, ready, failed). */
  needsReview: number;
  ready: number;
  errors: number;
  approved: number;
  approvedValue: number;
  averageApprovedPrice: number | null;
  /** Sum of AI tag suggestions for items not yet approved (not a valuation). */
  pendingSuggestedValue: number;
  /** Approved items that had an AI price and where the operator chose a different one. */
  aiPriceChanged: number;
  aiPriceCompared: number;
  /** Median minutes between AI draft completion and approval, when both timestamps exist. */
  medianReviewMinutes: number | null;
  lastUpdated: string | null;
}

export function saleStats(items: Item[]): SaleStats {
  const approvedItems = items.filter((i) => i.status === "approved" && i.approved_price != null);
  const approvedValue = approvedItems.reduce((sum, i) => sum + (i.approved_price ?? 0) * 1, 0);
  const compared = approvedItems.filter((i) => i.price_changed_by_operator != null);
  const reviewMinutes = approvedItems
    .filter((i) => i.ai_completed_at && i.approved_at)
    .map((i) => (new Date(i.approved_at!).getTime() - new Date(i.ai_completed_at!).getTime()) / 60000)
    .filter((m) => m >= 0);
  const count = (s: Item["status"]) => items.filter((i) => i.status === s).length;
  return {
    total: items.length,
    draft: count("draft"),
    analyzing: count("analyzing"),
    needsReview: items.filter((i) => isActionable(i.status)).length,
    ready: count("ready"),
    errors: count("error"),
    approved: approvedItems.length,
    approvedValue: round2(approvedValue),
    averageApprovedPrice: approvedItems.length ? round2(approvedValue / approvedItems.length) : null,
    pendingSuggestedValue: round2(
      items.filter((i) => i.status !== "approved").reduce((sum, i) => sum + (i.suggested_tag_price ?? 0), 0),
    ),
    aiPriceChanged: compared.filter((i) => i.price_changed_by_operator).length,
    aiPriceCompared: compared.length,
    medianReviewMinutes: reviewMinutes.length ? Math.round(median(reviewMinutes)! * 10) / 10 : null,
    lastUpdated: items.reduce<string | null>((max, i) => (!max || i.updated_at > max ? i.updated_at : max), null),
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
