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

/** Running analyses older than this are treated as abandoned and may be retried. */
export const STALE_ANALYSIS_MS = 5 * 60 * 1000;
/** After this long the UI tells the operator analysis is slower than usual. */
export const SLOW_ANALYSIS_MS = 45 * 1000;

export function isAnalysisInFlight(item: Pick<Item, "ai_status" | "analysis_started_at">, now = Date.now(), staleMs = STALE_ANALYSIS_MS): boolean {
  if (item.ai_status !== "queued" && item.ai_status !== "running") return false;
  if (!item.analysis_started_at) return false;
  return now - new Date(item.analysis_started_at).getTime() < staleMs;
}

/**
 * Elapsed-time-aware analysis state for display. An item waiting in the
 * queue is "queued" however long it waits; only running work can stall.
 */
export function analysisTiming(
  item: Pick<Item, "status" | "analysis_started_at"> & Partial<Pick<Item, "ai_status">>,
  now = Date.now(),
  staleMs = STALE_ANALYSIS_MS,
): "none" | "queued" | "running" | "slow" | "stalled" {
  if (item.status !== "analyzing") return "none";
  if (item.ai_status === "queued") return "queued";
  const started = item.analysis_started_at ? new Date(item.analysis_started_at).getTime() : now;
  const elapsed = now - started;
  if (elapsed >= staleMs) return "stalled";
  if (elapsed >= Math.min(SLOW_ANALYSIS_MS, staleMs / 2)) return "slow";
  return "running";
}

/** Items the operator can act on in batch review (analyzing items are listed separately). */
export const isActionable = (s: ItemStatus) => s === "needs_review" || s === "ready" || s === "error" || s === "draft";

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
