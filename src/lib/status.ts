import type { EvidenceQuality, Item, ItemStatus } from "./types";

/** Allowed item status transitions. Anything else is a programming error. */
export const STATUS_TRANSITIONS: Record<ItemStatus, ItemStatus[]> = {
  draft: ["analyzing", "needs_review", "ready", "approved"],
  analyzing: ["needs_review", "ready", "error", "analyzing"],
  needs_review: ["analyzing", "ready", "approved", "needs_review"],
  ready: ["analyzing", "needs_review", "approved", "ready"],
  approved: ["needs_review"], // reopen
  error: ["analyzing", "needs_review", "ready", "approved"],
};

export function canTransition(from: ItemStatus, to: ItemStatus): boolean {
  return from === to || STATUS_TRANSITIONS[from].includes(to);
}

export function assertTransition(from: ItemStatus, to: ItemStatus): void {
  if (!canTransition(from, to)) {
    throw new InvalidTransitionError(from, to);
  }
}

export class InvalidTransitionError extends Error {
  constructor(
    public from: ItemStatus,
    public to: ItemStatus,
  ) {
    super(`Item cannot move from "${from}" to "${to}".`);
  }
}

/**
 * After analysis or pricing, decide whether the item needs attention
 * or is ready for a quick approval.
 */
export function reviewStatusFor(item: Pick<Item, "specialist_review" | "suggested_tag_price">, evidence: EvidenceQuality | null): ItemStatus {
  if (item.specialist_review) return "needs_review";
  if (item.suggested_tag_price == null) return "needs_review";
  if (evidence === "strong" || evidence === "moderate") return "ready";
  return "needs_review";
}

/** Analysis runs older than this are treated as abandoned and may be retried. */
export const STALE_ANALYSIS_MS = 3 * 60 * 1000;

export function isAnalysisInFlight(item: Pick<Item, "ai_status" | "analysis_started_at">, now = Date.now()): boolean {
  if (item.ai_status !== "queued" && item.ai_status !== "running") return false;
  if (!item.analysis_started_at) return false;
  return now - new Date(item.analysis_started_at).getTime() < STALE_ANALYSIS_MS;
}

export const STATUS_LABELS: Record<ItemStatus, string> = {
  draft: "Draft",
  analyzing: "Analyzing",
  needs_review: "Needs Review",
  ready: "Ready to Approve",
  approved: "Approved",
  error: "Analysis Failed",
};

export const EVIDENCE_LABELS: Record<EvidenceQuality, string> = {
  strong: "Strong evidence",
  moderate: "Moderate evidence",
  weak: "Weak evidence",
  insufficient: "Insufficient evidence",
};
