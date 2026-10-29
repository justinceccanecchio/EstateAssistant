import "server-only";
import { ServiceError } from "../errors";
import { randomUUID } from "node:crypto";
import { AiError, aiConfigured, getAiProvider } from "../ai";
import { analysisToFields, AI_EDITABLE_FIELDS, normalizeAnalysis } from "../ai/normalize";
import { ANALYSIS_PROMPT_VERSION, PRICING_PROMPT_VERSION } from "../ai/prompts";
import { approvalChecks, blockingChecks, missingAcknowledgements } from "../approval";
import { getCompany, type RequestContext } from "../auth/context";
import { can, STAFF_ITEM_FIELDS } from "../auth/permissions";
import { assertCanAnalyze, billingChoiceRequired, isNewReservation, markItemCounted, releaseReservations, reserveAllowance, usageSummary, type AllowanceOutcome } from "../billing/entitlements";
import { withOrgLock } from "../org-lock";
import { findHistoryComparables } from "./history";
import { configuredProviders } from "../comps";
import { manualComparable } from "../comps/providers/manual";
import { getRepo, getStorage } from "../db";
import type { ItemPatch } from "../db/repository";
import { AI_NOT_CONFIGURED_MESSAGE, env } from "../env";
import { formatMoney, itemNumber, saleLocation, sanitizeUrl } from "../format";
import { currentFingerprint, isPricingStale, pricingInputs } from "../pricing/fingerprint";
import { applyPricingGuardrails, evidenceSnapshot, evidenceWarnings, insufficientResult, rulesRecommendation, summarizeComparables, unselectedWarning } from "../pricing/engine";
import { tagFriendly } from "../pricing/round";
import type { ComparableInput, UpdateItemInput } from "../schemas";
import { canTransition, reviewStatusFor } from "../status";
import type { AnalysisJob, ApprovalRecord, Comparable, FieldSource, Item, ItemPhoto, ItemStatus, PricingOutput, Sale } from "../types";
import { isDemoPath, loadImagesForAi, MAX_ANALYSIS_PHOTOS } from "./photos";

export { ServiceError };

export const APPROVED_LOCK_MESSAGE = "This item is approved. Reopen it to make changes.";

/* ------------------------------------------------------------------ */
/* Loading with ownership checks                                       */
/* ------------------------------------------------------------------ */

export async function loadSale(ctx: RequestContext, saleId: string): Promise<Sale> {
  const repo = await getRepo();
  const sale = await repo.getSale(ctx.workspaceId, saleId);
  if (!sale) throw new ServiceError("Sale not found.", 404);
  return sale;
}

export async function loadItem(ctx: RequestContext, itemId: string): Promise<Item> {
  const repo = await getRepo();
  const item = await repo.getItem(itemId);
  if (!item || item.workspace_id !== ctx.workspaceId) throw new ServiceError("Item not found.", 404);
  return item;
}

/** Approved items are locked: content, photos and evidence change only after reopening. */
function assertEditable(item: Item) {
  if (item.status === "approved") throw new ServiceError(APPROVED_LOCK_MESSAGE, 409);
}

async function log(item: Pick<Item, "workspace_id" | "sale_id" | "id">, type: string, message: string, metadata: Record<string, unknown> = {}) {
  try {
    const repo = await getRepo();
    await repo.logActivity({ workspace_id: item.workspace_id, sale_id: item.sale_id, item_id: item.id, type, message, metadata });
  } catch (err) {
    console.error("activity log failed", err);
  }
}

function label(item: Pick<Item, "item_number" | "title" | "quick_label">) {
  return `Item ${itemNumber(item.item_number)}${item.title || item.quick_label ? ` (${item.title ?? item.quick_label})` : ""}`;
}

async function setStatus(item: Item, to: ItemStatus, patch: ItemPatch = {}): Promise<Item> {
  const repo = await getRepo();
  if (!canTransition(item.status, to)) {
    throw new ServiceError(`This item is ${item.status.replace("_", " ")} and can't move to ${to.replace("_", " ")}.`, 409);
  }
  return repo.updateItem(item.id, { ...patch, status: to });
}

function normalizeValue(v: unknown) {
  if (v === "" || v === undefined) return "null";
  return JSON.stringify(v);
}

/* ------------------------------------------------------------------ */
/* Create / edit                                                       */
/* ------------------------------------------------------------------ */

export async function createItem(
  ctx: RequestContext,
  saleId: string,
  input: { client_request_id: string; quick_label?: string | null; operator_notes?: string | null; quantity?: number; location?: string | null },
) {
  const sale = await loadSale(ctx, saleId);
  const repo = await getRepo();
  const result = await repo.createItem({
    sale_id: sale.id,
    workspace_id: ctx.workspaceId,
    client_request_id: input.client_request_id,
    quick_label: input.quick_label ?? null,
    operator_notes: input.operator_notes ?? null,
    quantity: input.quantity,
    location: input.location ?? null,
  });
  if (result.created && input.location && result.item.location !== input.location) {
    result.item = await repo.updateItem(result.item.id, { location: input.location });
  }
  if (result.created) await log(result.item, "item_created", `${label(result.item)} created`);
  return result;
}

/** Fields that stay editable on an approved item (they don't change what was approved). */
const EDITABLE_WHEN_APPROVED = new Set(["operator_notes", "location"]);
const TRACKED_FIELDS = [
  ...AI_EDITABLE_FIELDS,
  "functional_status",
  "operator_notes",
  "quick_label",
  "location",
  "missing_information",
  "draft_price",
  "approved_price",
] as const;
/** Changes that aren't content edits (don't count toward edit_count). */
const UNCOUNTED = new Set(["draft_price", "location"]);

/** Apply operator edits. Every change is recorded as a revision; AI drafts are never overwritten in history. */
export async function updateItemFields(ctx: RequestContext, itemId: string, input: UpdateItemInput): Promise<Item> {
  if (!can(ctx.role, "edit_items")) {
    const blocked = Object.keys(input).filter((k) => !STAFF_ITEM_FIELDS.has(k));
    if (blocked.length) throw new ServiceError("Your role can capture items but not edit their details or prices.", 403);
  }
  if (("draft_price" in input || "approved_price" in input) && !can(ctx.role, "price")) throw new ServiceError("Your role can't set prices.", 403);
  const item = await loadItem(ctx, itemId);
  const repo = await getRepo();
  const patch: ItemPatch = {};
  const revisions: { field: string; old_value: unknown; new_value: unknown }[] = [];
  const sources: Record<string, FieldSource> = { ...item.field_sources };

  for (const field of TRACKED_FIELDS) {
    if (!(field in input)) continue;
    const next = (input as Record<string, unknown>)[field];
    const prev = (item as unknown as Record<string, unknown>)[field];
    if (normalizeValue(next) === normalizeValue(prev)) continue;
    if (item.status === "approved" && !EDITABLE_WHEN_APPROVED.has(field)) throw new ServiceError(APPROVED_LOCK_MESSAGE, 409);
    (patch as Record<string, unknown>)[field] = next === "" ? null : next;
    revisions.push({ field, old_value: prev ?? null, new_value: next ?? null });
    if ((AI_EDITABLE_FIELDS as readonly string[]).includes(field)) sources[field] = "operator";
  }
  if (!revisions.length) return item;

  patch.field_sources = sources;
  patch.edit_count = item.edit_count + revisions.filter((r) => !UNCOUNTED.has(r.field)).length;
  const updated = await repo.updateItem(item.id, patch);
  await repo.insertRevisions(
    revisions.filter((r) => r.field !== "draft_price").map((r) => ({ ...r, item_id: item.id, source: "operator" as const })),
  );
  const resolved = revisions.find((r) => r.field === "missing_information");
  if (resolved) {
    const before = (resolved.old_value as string[]) ?? [];
    const after = (resolved.new_value as string[]) ?? [];
    const done = before.filter((m) => !after.includes(m));
    if (done.length) await log(item, "check_resolved", `Marked resolved: ${done.join("; ")}`);
  }
  const content = revisions.filter((r) => !["draft_price", "missing_information", "approved_price"].includes(r.field));
  if (content.length) await log(item, "item_edited", `Edited ${content.map((r) => r.field.replace(/_/g, " ")).join(", ")}`);
  return updated;
}

/** Operator confirms the AI wording as-is, so fields no longer show "AI draft". Optional — approval does this too. */
export async function acceptDraft(ctx: RequestContext, itemId: string) {
  const item = await loadItem(ctx, itemId);
  assertEditable(item);
  if (!item.ai_draft) throw new ServiceError("There is no AI draft to accept yet.");
  const repo = await getRepo();
  const sources = { ...item.field_sources };
  for (const f of AI_EDITABLE_FIELDS) if (sources[f] === "ai") sources[f] = "ai_accepted";
  const updated = await repo.updateItem(item.id, { field_sources: sources });
  await log(item, "draft_accepted", "AI wording accepted");
  return updated;
}

export async function deleteItem(ctx: RequestContext, itemId: string) {
  const item = await loadItem(ctx, itemId);
  const repo = await getRepo();
  const photos = await repo.listPhotos(item.id);
  await repo.deleteItem(item.id);
  // An analysis that never finished gives its reservation back; a counted item stays counted.
  await releaseReservations(item.workspace_id, [item.id]);
  await removeStoredPhotos(photos);
}

async function removeStoredPhotos(photos: ItemPhoto[]) {
  const keys = photos.filter((p) => !isDemoPath(p.storage_path)).flatMap((p) => [p.storage_path, p.thumb_path].filter(Boolean) as string[]);
  if (keys.length) await getStorage().remove(keys).catch((err) => console.error("photo cleanup failed", err));
}

/** Delete a sale and its stored photo files (database rows cascade in both backends). */
export async function deleteSale(ctx: RequestContext, saleId: string) {
  const sale = await loadSale(ctx, saleId);
  const repo = await getRepo();
  const photos = await repo.listSalePhotos(sale.id);
  const itemIds = (await repo.listItems(sale.id)).map((i) => i.id);
  await repo.deleteSale(sale.id);
  await releaseReservations(sale.workspace_id, itemIds);
  await removeStoredPhotos(photos);
}

/* ------------------------------------------------------------------ */
/* Photos                                                              */
/* ------------------------------------------------------------------ */

/** Reorder photos; the first photo is always the primary photo. */
export async function reorderPhotos(ctx: RequestContext, itemId: string, input: { order?: string[]; primary_photo_id?: string }) {
  const item = await loadItem(ctx, itemId);
  assertEditable(item);
  const repo = await getRepo();
  const photos = await repo.listPhotos(item.id);
  let ids = photos.map((p) => p.id);
  if (input.order) {
    const valid = input.order.filter((id) => ids.includes(id));
    ids = [...valid, ...ids.filter((id) => !valid.includes(id))];
  }
  if (input.primary_photo_id && ids.includes(input.primary_photo_id)) {
    ids = [input.primary_photo_id, ...ids.filter((id) => id !== input.primary_photo_id)];
  }
  await repo.setPhotoPositions(item.id, ids);
  await repo.updateItem(item.id, { primary_photo_id: ids[0] ?? null });
  return repo.listPhotos(item.id);
}

export async function removePhoto(ctx: RequestContext, itemId: string, photoId: string) {
  const item = await loadItem(ctx, itemId);
  assertEditable(item);
  const repo = await getRepo();
  const photo = await repo.getPhoto(photoId);
  if (!photo || photo.item_id !== item.id) throw new ServiceError("Photo not found.", 404);
  await repo.deletePhoto(photo.id);
  await removeStoredPhotos([photo]);
  const remaining = await repo.listPhotos(item.id);
  await repo.setPhotoPositions(item.id, remaining.map((p) => p.id));
  await repo.updateItem(item.id, {
    primary_photo_id: remaining[0]?.id ?? null,
    analysis_photo_ids: item.analysis_photo_ids ? item.analysis_photo_ids.filter((id) => id !== photo.id) : null,
  });
  await log(item, "photo_deleted", "Photo removed");
}

/** Choose which photos the AI analyzes (up to the supported limit). */
export async function setAnalysisPhotos(ctx: RequestContext, itemId: string, photoIds: string[]) {
  const item = await loadItem(ctx, itemId);
  assertEditable(item);
  const repo = await getRepo();
  const photos = await repo.listPhotos(item.id);
  const valid = [...new Set(photoIds)].filter((id) => photos.some((p) => p.id === id));
  if (!valid.length) throw new ServiceError("Choose at least one photo for analysis.");
  if (valid.length > MAX_ANALYSIS_PHOTOS) throw new ServiceError(`Choose up to ${MAX_ANALYSIS_PHOTOS} photos for analysis.`);
  return repo.updateItem(item.id, { analysis_photo_ids: valid });
}

/** The photos an analysis will use: the operator's selection (in photo order), else the first photos. */
export function photosForAnalysis(item: Pick<Item, "analysis_photo_ids">, photos: ItemPhoto[]): ItemPhoto[] {
  if (item.analysis_photo_ids?.length) {
    const chosen = photos.filter((p) => item.analysis_photo_ids!.includes(p.id));
    if (chosen.length) return chosen.slice(0, MAX_ANALYSIS_PHOTOS);
  }
  return photos.slice(0, MAX_ANALYSIS_PHOTOS);
}

/* ------------------------------------------------------------------ */
/* AI analysis                                                         */
/* ------------------------------------------------------------------ */

export function staleAnalysisMs() {
  return env.analysisStaleMs;
}

/**
 * Start (or retry) analysis. The claim is atomic in the repository, so two
 * simultaneous requests can never start duplicate runs. If a run is already
 * in flight, its id is returned. The caller schedules runAnalysis().
 */
export function queueAnalysis(
  ctx: RequestContext,
  itemId: string,
  opts: { preReserved?: AllowanceOutcome } = {},
): Promise<{ runId: string; jobId: string | null; alreadyRunning: boolean; item: Item }> {
  // Callers that already reserved allowance (bulk) hold the company lock themselves.
  return opts.preReserved ? queueAnalysisUnlocked(ctx, itemId, opts) : withOrgLock(ctx.workspaceId, () => queueAnalysisUnlocked(ctx, itemId, opts));
}

async function queueAnalysisUnlocked(
  ctx: RequestContext,
  itemId: string,
  opts: { preReserved?: AllowanceOutcome },
): Promise<{ runId: string; jobId: string | null; alreadyRunning: boolean; item: Item }> {
  const item = await loadItem(ctx, itemId);
  assertEditable(item);
  const repo = await getRepo();
  if (!aiConfigured()) throw new ServiceError(AI_NOT_CONFIGURED_MESSAGE, 503, { code: "ai_not_configured" });
  const photos = await repo.listPhotos(item.id);
  if (!photos.length) throw new ServiceError("Add at least one photo before analysis.");
  if (!canTransition(item.status, "analyzing")) throw new ServiceError("This item can't be analyzed right now.", 409);

  // An item waiting in the queue, or being analyzed within its lease, is left alone.
  const nowIso = new Date().toISOString();
  const active = await repo.selectRows("analysis_jobs", { match: { item_id: item.id }, in: { field: "status", values: ["queued", "running"] } });
  const live = active.find((j) => j.status === "queued" || (j.locked_until ?? "") > nowIso);
  if (live) return { runId: live.run_id ?? "", jobId: live.id, alreadyRunning: true, item };

  // Reserve allowance before any work starts (exact under concurrency; re-analysis uses none).
  let allowance = opts.preReserved;
  if (!allowance) {
    const company = await getCompany(item.workspace_id);
    await assertCanAnalyze(company, 1);
    allowance = (await reserveAllowance(company, [item]))[item.id];
    if (allowance === "blocked") throw billingChoiceRequired(company, ctx.role, (await usageSummary(company)).freeUsed);
  }
  const giveBack = () => (isNewReservation(allowance) ? releaseReservations(item.workspace_id, [item.id]) : Promise.resolve());

  const runId = randomUUID();
  const staleBefore = new Date(Date.now() - staleAnalysisMs()).toISOString();
  let claimed: Item | null;
  try {
    claimed = await repo.claimAnalysisRun(item.id, runId, nowIso, staleBefore);
  } catch (err) {
    await giveBack();
    throw err;
  }
  if (!claimed) {
    const current = (await repo.getItem(item.id))!;
    // Nothing will run for this item (e.g. it was approved meanwhile): give back a reservation made just now.
    // If another run is in flight, it carries the reservation.
    if (!current.current_analysis_run_id) await giveBack();
    if (current.status === "approved") throw new ServiceError(APPROVED_LOCK_MESSAGE, 409);
    return { runId: current.current_analysis_run_id ?? "", jobId: null, alreadyRunning: true, item: current };
  }
  try {
    return await startRun(item, claimed, runId, active, photos, nowIso);
  } catch (err) {
    await giveBack();
    throw err;
  }
}

async function startRun(item: Item, claimed: Item, runId: string, active: AnalysisJob[], photos: ItemPhoto[], nowIso: string) {
  const repo = await getRepo();
  // A stalled job (worker gone past its lease) is superseded by the new run.
  for (const j of active) await repo.updateRow("analysis_jobs", j.id, { status: "canceled", last_error: "Superseded by a retry" });

  const provider = getAiProvider();
  const selected = photosForAnalysis(item, photos);
  await repo.insertAnalysisRun({
    id: runId,
    item_id: item.id,
    operation: "item_analysis",
    provider: provider.name,
    model: provider.model,
    prompt_version: ANALYSIS_PROMPT_VERSION,
    status: "running",
    input_summary: {
      photo_count: selected.length,
      photo_ids: selected.map((p) => p.id),
      total_photos: photos.length,
      quick_label: item.quick_label,
    },
    output: null,
    error: null,
    error_code: null,
    latency_ms: null,
    input_tokens: null,
    output_tokens: null,
    estimated_cost_usd: null,
    started_at: nowIso,
    completed_at: null,
  });
  const job = await repo.insertRow("analysis_jobs", {
    org_id: item.workspace_id,
    sale_id: item.sale_id,
    item_id: item.id,
    status: "queued",
    run_id: runId,
    attempts: 0,
    max_attempts: 3,
    run_after: nowIso,
    locked_until: null,
    last_error: null,
  });
  if (item.status === "error" || item.ai_status === "queued" || item.ai_status === "running") {
    await log(claimed, "analysis_retried", "Analysis restarted");
  }
  return { runId, jobId: job.id, alreadyRunning: false, item: claimed };
}

/**
 * Execute an analysis run: read photos → (optional) find comparables →
 * price. Every write is guarded by the run id, so a superseded run can't
 * overwrite newer results. The item stays "analyzing" until pricing is done,
 * and always ends reviewable or in an explicit error state.
 */
export type RunOutcome = "succeeded" | "failed" | "retry" | "superseded";

export async function runAnalysis(itemId: string, runId: string, opts: { canRetry?: (code: string) => boolean } = {}): Promise<RunOutcome> {
  const repo = await getRepo();
  const started = Date.now();
  // analysis_started_at marks when work actually began (not when it was queued).
  const item = await repo.updateItemIfRun(itemId, runId, { ai_status: "running", ai_stage: "reading_photos", analysis_started_at: new Date(started).toISOString() });
  if (!item) return "superseded";

  try {
    // Testing tool: fail the next N analyses. Take one "failure" at a time so parallel runs can't both use the same one.
    const simulate = await withOrgLock(`simulate:${item.workspace_id}`, async () => {
      const workspace = await repo.getWorkspace(item.workspace_id);
      if (!workspace || (workspace.settings.simulate_ai_failures ?? 0) <= 0) return false;
      await repo.updateWorkspaceSettings(workspace.id, { simulate_ai_failures: (workspace.settings.simulate_ai_failures ?? 1) - 1 });
      return true;
    });
    if (simulate) throw new AiError("simulated");

    const photos = await repo.listPhotos(item.id);
    const selected = photosForAnalysis(item, photos);
    const images = await loadImagesForAi(selected);
    if (!images.length) throw new AiError("no_photos");

    const provider = getAiProvider();
    const result = await provider.analyzeItem({
      images,
      hints: { quick_label: item.quick_label, operator_notes: item.operator_notes, quantity: item.quantity },
      itemId: item.id,
    });
    let analysis;
    try {
      analysis = normalizeAnalysis(result.output);
    } catch (err) {
      throw new AiError("malformed", err instanceof Error ? err.message : undefined);
    }

    // Usage for billing and cost tracking (recorded even if the run is later superseded: the call happened).
    await repo.insertRow("usage_events", {
      org_id: item.workspace_id,
      kind: "item_analysis",
      sale_id: item.sale_id,
      item_id: item.id,
      billable: true,
      input_tokens: result.usage?.input_tokens ?? null,
      output_tokens: result.usage?.output_tokens ?? null,
      cost_usd: result.usage?.estimated_cost_usd ?? null,
    });

    // Re-read: the operator may have edited fields while the AI was working.
    const fresh = await repo.getItem(item.id);
    if (!fresh || fresh.current_analysis_run_id !== runId) return "superseded";

    const fields = analysisToFields(analysis);
    const patch: ItemPatch = {};
    const sources: Record<string, FieldSource> = { ...fresh.field_sources };
    const revisions: { field: string; old_value: unknown; new_value: unknown }[] = [];
    for (const f of AI_EDITABLE_FIELDS) {
      if (sources[f] === "operator") continue; // never overwrite operator edits
      const prev = (fresh as unknown as Record<string, unknown>)[f];
      (patch as Record<string, unknown>)[f] = fields[f];
      sources[f] = "ai";
      if (normalizeValue(prev) !== normalizeValue(fields[f])) revisions.push({ field: f, old_value: prev ?? null, new_value: fields[f] ?? null });
    }
    const completedAt = new Date().toISOString();
    const updated = await repo.updateItemIfRun(fresh.id, runId, {
      ...patch,
      field_sources: sources,
      ai_draft: analysis,
      ai_notes: analysis.era_or_age ? `Era/age (${analysis.field_basis.era}): ${analysis.era_or_age}` : null,
      identification_evidence: analysis.identification_evidence,
      visible_identifiers: analysis.visible_identifiers,
      missing_information: analysis.missing_information,
      search_terms: analysis.search_terms_for_comparables,
      field_basis: analysis.field_basis,
      specialist_review: analysis.special_review_recommended,
      specialist_review_reason: analysis.special_review_reason,
      analyzed_photo_ids: selected.map((p) => p.id),
      ai_error: null,
      ai_completed_at: completedAt,
      ai_stage: "finding_comparables",
      // ai_status stays "running" and status stays "analyzing" until pricing finishes.
    });
    if (!updated) return "superseded";
    // The item's first successful analysis counts once (a re-analysis finds it already counted).
    const company = await repo.getWorkspace(updated.workspace_id);
    if (company) await markItemCounted(company, updated);
    await repo.insertRevisions(revisions.map((r) => ({ ...r, item_id: updated.id, source: "ai" as const })));
    await repo.updateAnalysisRun(runId, {
      status: "succeeded",
      output: analysis,
      model: result.model,
      latency_ms: Date.now() - started,
      input_tokens: result.usage?.input_tokens ?? null,
      output_tokens: result.usage?.output_tokens ?? null,
      estimated_cost_usd: result.usage?.estimated_cost_usd ?? null,
      completed_at: completedAt,
    });
    await log(updated, "analysis_completed", `AI analysis completed: "${analysis.title}" (${selected.length} photo${selected.length === 1 ? "" : "s"})`, {
      run_id: runId,
      provider: provider.name,
    });

    // Continue the pipeline — each stage re-checks that this run is still current.
    try {
      await autoSearchComparables(updated, runId).catch((err) => console.error("auto comps failed", err));
      if (!(await repo.updateItemIfRun(updated.id, runId, { ai_stage: "pricing" }))) return "superseded";
      await generatePricing(updated.id, undefined, { runId });
    } catch (err) {
      console.error("auto pricing failed", err);
    } finally {
      // Never leave the item stuck in "analyzing" if pricing didn't finish it.
      const final = await repo.getItem(updated.id);
      if (final && final.current_analysis_run_id === runId && final.status === "analyzing") {
        await repo.updateItemIfRun(updated.id, runId, { status: "needs_review", ai_status: "succeeded", ai_stage: null });
      }
    }
    return "succeeded";
  } catch (err) {
    const aiErr = err instanceof AiError ? err : new AiError("unknown", err instanceof Error ? err.message : String(err));
    console.error(`analysis failed for item ${itemId}:`, aiErr.code, aiErr.message);
    await repo
      .updateAnalysisRun(runId, {
        status: "failed",
        error: aiErr.message.slice(0, 1000),
        error_code: aiErr.code,
        latency_ms: Date.now() - started,
        completed_at: new Date().toISOString(),
      })
      .catch(() => undefined);
    if (opts.canRetry?.(aiErr.code)) {
      // Temporary problem (busy, timeout, outage): the queue will try again shortly.
      const back = await repo.updateItemIfRun(itemId, runId, { ai_status: "queued", ai_stage: "queued", ai_error: null });
      return back ? "retry" : "superseded";
    }
    const failed = await repo.updateItemIfRun(itemId, runId, { status: "error", ai_status: "failed", ai_stage: null, ai_error: aiErr.userMessage });
    if (failed) await log(failed, "analysis_failed", `AI analysis failed: ${aiErr.userMessage}`, { run_id: runId, code: aiErr.code });
    return failed ? "failed" : "superseded";
  }
}

/* ------------------------------------------------------------------ */
/* Comparables                                                         */
/* ------------------------------------------------------------------ */

export async function addManualComparable(ctx: RequestContext, itemId: string, input: ComparableInput): Promise<Comparable> {
  const item = await loadItem(ctx, itemId);
  assertEditable(item);
  const repo = await getRepo();
  const [comp] = await repo.addComparables([{ ...manualComparable(input), item_id: item.id }]);
  await log(item, "comparable_added", `Comparable C${comp.ref_number} added: ${input.source_name}, ${input.price_type} ${formatMoney(input.price)}`);
  return comp;
}

const MANUAL_ONLY_FIELDS = ["source_name", "title", "url", "shipping", "buyer_premium", "location", "sale_date", "condition"] as const;

export async function updateComparable(ctx: RequestContext, itemId: string, compId: string, patch: Partial<Comparable>) {
  const item = await loadItem(ctx, itemId);
  assertEditable(item);
  const repo = await getRepo();
  const comps = await repo.listComparables(item.id);
  const comp = comps.find((c) => c.id === compId);
  if (!comp) throw new ServiceError("Comparable not found.", 404);
  if (comp.source_type === "demo_fixture" && Object.keys(patch).some((k) => k !== "included")) {
    throw new ServiceError("Demo comparables can only be selected or unselected.");
  }
  if (comp.source_type !== "manual" && MANUAL_ONLY_FIELDS.some((k) => k in patch)) {
    throw new ServiceError("Only comparables you entered can be edited. Retrieved listings can be classified and selected.");
  }
  const clean: Partial<Comparable> = { ...patch };
  if ("url" in clean) clean.url = sanitizeUrl(clean.url);
  // A lead with an unknown price type cannot be selected until classified.
  const nextType = clean.price_type ?? comp.price_type;
  const nextPrice = clean.price ?? comp.price;
  const nextIncluded = clean.included ?? comp.included;
  if (nextIncluded && nextType === "unknown") throw new ServiceError("Mark this comparable as an asking or sold price before using it.");
  if (nextIncluded && nextPrice == null) throw new ServiceError("Enter the price before using this comparable.");
  const updated = await repo.updateComparable(comp.id, clean);
  if (clean.included !== undefined && clean.included !== comp.included) {
    await log(item, "comparable_selection", `${clean.included ? "Selected" : "Unselected"} C${comp.ref_number} "${comp.title.slice(0, 60)}"`);
  } else if (Object.keys(clean).length) {
    await log(item, "comparable_edited", `Edited comparable C${comp.ref_number}`);
  }
  return updated;
}

export async function deleteComparable(ctx: RequestContext, itemId: string, compId: string) {
  const item = await loadItem(ctx, itemId);
  assertEditable(item);
  const repo = await getRepo();
  const comps = await repo.listComparables(item.id);
  const comp = comps.find((c) => c.id === compId);
  if (!comp) throw new ServiceError("Comparable not found.", 404);
  if (comp.source_type === "demo_fixture") throw new ServiceError("Demo comparables can't be deleted; unselect them instead.");
  await repo.deleteComparable(compId);
  await log(item, "comparable_removed", `Comparable C${comp.ref_number} removed`);
}

export interface CompSearchResult {
  added: number;
  providers: { id: string; name: string; added: number; error: string | null }[];
}

export async function searchComparables(ctx: RequestContext, itemId: string, terms?: string[]): Promise<CompSearchResult> {
  const item = await loadItem(ctx, itemId);
  assertEditable(item);
  return runComparableSearch(item, terms);
}

async function autoSearchComparables(item: Item, runId: string) {
  if (!item.search_terms.length && !item.title) return;
  const repo = await getRepo();
  const existing = await repo.listComparables(item.id);
  if (existing.some((c) => c.source_type !== "manual")) return; // already searched once
  if (!(await repo.updateItemIfRun(item.id, runId, { ai_stage: "finding_comparables" }))) return;
  await runComparableSearch(item, undefined, runId);
}

async function runComparableSearch(item: Item, terms?: string[], runId?: string): Promise<CompSearchResult> {
  const repo = await getRepo();
  const providers = configuredProviders();
  const searchTerms = (terms?.length ? terms : item.search_terms).filter(Boolean);
  if (!searchTerms.length && (item.title || item.quick_label)) searchTerms.push((item.title ?? item.quick_label)!);
  const result: CompSearchResult = { added: 0, providers: [] };

  // The company's own sold history: always available, the most relevant evidence it has.
  try {
    const history = await findHistoryComparables(item, searchTerms, 6);
    if (runId && (await repo.getItem(item.id))?.current_analysis_run_id !== runId) return result;
    const existing = await repo.listComparables(item.id);
    const seen = new Set(existing.map((c) => c.external_id).filter(Boolean));
    const fresh = history.filter((c) => !seen.has(c.external_id));
    const created = await repo.addComparables(fresh.map((c) => ({ ...c, item_id: item.id })));
    result.added += created.length;
    result.providers.push({ id: "company_history", name: "Your past sales", added: created.length, error: null });
    if (created.length) await log(item, "comparables_found", `${created.length} sold record${created.length === 1 ? "" : "s"} found in your past sales`);
  } catch (err) {
    result.providers.push({ id: "company_history", name: "Your past sales", added: 0, error: err instanceof Error ? err.message : "Search failed" });
  }

  for (const p of providers) {
    try {
      const found = await p.search({ terms: searchTerms, item, limit: 8 });
      // Superseded pipeline runs must not add evidence.
      if (runId && (await repo.getItem(item.id))?.current_analysis_run_id !== runId) return result;
      const existing = await repo.listComparables(item.id);
      const seen = new Set(existing.map((c) => c.external_id ?? c.url).filter(Boolean));
      const fresh = found.filter((c) => {
        const key = c.external_id ?? c.url;
        if (key && seen.has(key)) return false;
        if (key) seen.add(key);
        return true;
      });
      // Retrieved listings are candidates: never used for pricing until the operator selects them.
      const created = await repo.addComparables(fresh.map((c) => ({ ...c, item_id: item.id, included: false })));
      result.added += created.length;
      result.providers.push({ id: p.id, name: p.status().name, added: created.length, error: null });
      if (created.length) await log(item, "comparables_found", `${created.length} candidate listing${created.length === 1 ? "" : "s"} found via ${p.status().name}`);
    } catch (err) {
      result.providers.push({ id: p.id, name: p.status().name, added: 0, error: err instanceof Error ? err.message : "Search failed" });
    }
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Pricing                                                             */
/* ------------------------------------------------------------------ */

/**
 * Produce a price recommendation from the item's selected comparables.
 * With no usable comparables this returns "insufficient" WITHOUT calling the
 * AI. Every path (AI, rules, AI-failure fallback) passes through the same
 * guardrails. The recommendation records a fingerprint of its inputs and a
 * snapshot of its evidence, so later edits make it visibly outdated rather
 * than silently rewriting its basis.
 */
export async function generatePricing(
  itemId: string,
  ctx?: RequestContext,
  opts: { runId?: string } = {},
): Promise<{ item: Item; pricing: PricingOutput; provider: string }> {
  const repo = await getRepo();
  const item = ctx ? await loadItem(ctx, itemId) : await repo.getItem(itemId);
  if (!item) throw new ServiceError("Item not found.", 404);
  if (!opts.runId) {
    assertEditable(item);
    if (item.status === "analyzing") throw new ServiceError("Wait for analysis to finish, then update the suggestion.", 409);
  }
  const sale = await repo.getSale(item.workspace_id, item.sale_id);
  const comps = await repo.listComparables(item.id);
  const summary = summarizeComparables(comps);
  const started = Date.now();

  let pricing: PricingOutput;
  let providerName = "rules";
  let model: string | null = "rules-engine";
  let usage: { input_tokens: number | null; output_tokens: number | null; estimated_cost_usd: number | null } | null = null;
  let aiFailure: string | null = null;

  const estimate = item.ai_draft?.value_estimate;
  if (summary.usable.length === 0 && estimate && estimate.low != null && estimate.high != null && !item.specialist_review) {
    // No comparable sales: offer the AI's own rough range, clearly labeled as an estimate, never as evidence.
    const base = insufficientResult(item, comps, evidenceWarnings(item, summary));
    pricing = {
      ...base,
      suggested_low: tagFriendly(estimate.low),
      suggested_high: Math.max(tagFriendly(estimate.low), tagFriendly(estimate.high)),
      suggested_tag_price: tagFriendly((estimate.low + estimate.high) / 2),
      evidence_quality: "weak",
      rationale: `AI estimate from the photos and general knowledge — not based on comparable sales.${estimate.reasoning ? ` ${estimate.reasoning}` : ""}`,
      warnings: summary.unselected
        ? [`AI estimate only. ${unselectedWarning(summary.unselected)}`, ...base.warnings.filter((w) => w !== unselectedWarning(summary.unselected))]
        : ["No comparable sales were found. Treat this as a starting point: check it, or add a comparable you trust.", ...base.warnings.filter((w) => !/No usable comparable/i.test(w))],
    };
    providerName = "ai_estimate";
    model = null;
  } else if (summary.usable.length === 0) {
    pricing = insufficientResult(item, comps, evidenceWarnings(item, summary));
  } else if (!aiConfigured()) {
    // Without AI, price straight from the operator's comparables with the transparent rules engine.
    const { warnings: _w, ...rules } = rulesRecommendation(item, comps);
    void _w;
    pricing = applyPricingGuardrails(rules, item, comps);
  } else {
    const provider = getAiProvider();
    try {
      const result = await provider.priceItem({
        item,
        comparables: summary.usable.map((a) => a.comp),
        saleLocation: sale ? saleLocation(sale) || null : null,
      });
      pricing = applyPricingGuardrails(result.output, item, comps);
      providerName = provider.name === "mock" ? "rules" : provider.name;
      model = result.model;
      usage = result.usage;
      if (provider.name !== "mock") {
        await repo.insertRow("usage_events", {
          org_id: item.workspace_id,
          kind: "pricing",
          sale_id: item.sale_id,
          item_id: item.id,
          billable: false,
          input_tokens: result.usage?.input_tokens ?? null,
          output_tokens: result.usage?.output_tokens ?? null,
          cost_usd: result.usage?.estimated_cost_usd ?? null,
        });
      }
    } catch (err) {
      aiFailure = err instanceof AiError ? err.userMessage : "AI pricing failed.";
      const { warnings: _w, ...rules } = rulesRecommendation(item, comps);
      void _w;
      pricing = applyPricingGuardrails(rules, item, comps);
      pricing.warnings.unshift("AI pricing was unavailable, so this range was calculated directly from your comparables.");
    }
  }

  const inputs = pricingInputs(item, comps);
  const fp = currentFingerprint(item, comps);
  const run = await repo.insertPricingRun({
    item_id: item.id,
    provider: providerName,
    model,
    prompt_version: PRICING_PROMPT_VERSION,
    status: "succeeded",
    comparable_ids: comps.map((c) => c.id),
    input_fingerprint: fp,
    evidence: evidenceSnapshot(comps, pricing),
    output: pricing,
    error: aiFailure,
    latency_ms: Date.now() - started,
    input_tokens: usage?.input_tokens ?? null,
    output_tokens: usage?.output_tokens ?? null,
    estimated_cost_usd: usage?.estimated_cost_usd ?? null,
  });

  const specialist = item.specialist_review || pricing.specialist_review_recommended;
  const patch: ItemPatch = {
    suggested_low: pricing.suggested_low,
    suggested_high: pricing.suggested_high,
    suggested_tag_price: pricing.suggested_tag_price,
    evidence_quality: pricing.evidence_quality,
    pricing_rationale: pricing.rationale,
    pricing_warnings: pricing.warnings,
    latest_pricing_run_id: run.id,
    pricing_fingerprint: fp,
    pricing_inputs: inputs,
    specialist_review: specialist,
  };
  if (!item.specialist_review && pricing.specialist_review_recommended) {
    patch.specialist_review_reason = "Pricing review suggests value could vary more than comparables show.";
  }
  const nextStatus = reviewStatusFor({ specialist_review: specialist, suggested_tag_price: pricing.suggested_tag_price }, pricing.evidence_quality);
  let updated: Item | null;
  if (opts.runId) {
    // Final pipeline step: finish the run and hand the item to the operator.
    updated = await repo.updateItemIfRun(item.id, opts.runId, { ...patch, status: nextStatus, ai_status: "succeeded", ai_stage: null });
    if (!updated) return { item, pricing, provider: providerName }; // superseded: discard
  } else {
    if (item.status !== "approved" && item.status !== "analyzing" && item.status !== "draft") patch.status = nextStatus;
    if (item.status === "draft" && (item.title || item.ai_draft)) patch.status = nextStatus;
    updated = await repo.updateItem(item.id, patch);
  }
  if (item.suggested_tag_price !== pricing.suggested_tag_price) {
    await repo.insertRevisions([
      { item_id: item.id, field: "suggested_tag_price", old_value: item.suggested_tag_price, new_value: pricing.suggested_tag_price, source: "ai" },
    ]);
  }
  await log(
    item,
    "pricing_generated",
    pricing.suggested_tag_price != null
      ? `Price suggestion: ${formatMoney(pricing.suggested_tag_price)} (${pricing.evidence_quality} evidence)`
      : "Price suggestion: insufficient evidence",
    { pricing_run_id: run.id, provider: providerName },
  );
  return { item: updated, pricing, provider: providerName };
}

/* ------------------------------------------------------------------ */
/* Approval                                                            */
/* ------------------------------------------------------------------ */

/**
 * Approve using the shared policy in lib/approval.ts. Approving means the
 * operator reviewed the visible description and set the final price: AI
 * wording is accepted, and required acknowledgements are enforced here.
 */
export async function approveItem(ctx: RequestContext, itemId: string, input: { approved_price: number; acknowledged?: string[] }) {
  const item = await loadItem(ctx, itemId);
  if (item.status === "approved") throw new ServiceError("This item is already approved.", 409);
  const repo = await getRepo();
  const comps = await repo.listComparables(item.id);
  const stale = isPricingStale(item, comps);
  const acknowledged = input.acknowledged ?? [];
  const checks = approvalChecks(item, { price: input.approved_price, pricingStale: stale });
  const blocking = blockingChecks(checks);
  if (blocking.length) throw new ServiceError(blocking.map((c) => c.label).join(" "), 409, { checks: blocking });
  const missing = missingAcknowledgements(checks, acknowledged);
  if (missing.length) {
    throw new ServiceError(`Confirm before approving: ${missing.map((c) => c.label).join("; ")}.`, 422, { checks: missing });
  }

  const suggestionCurrent = item.suggested_tag_price != null && !stale;
  const aiPrice = item.suggested_tag_price;
  const changed = aiPrice != null ? input.approved_price !== aiPrice : null;
  const now = new Date().toISOString();
  const sources = { ...item.field_sources };
  for (const f of AI_EDITABLE_FIELDS) if (sources[f] === "ai") sources[f] = "ai_accepted";
  const latestRun = item.latest_pricing_run_id ? (await repo.listPricingRuns(item.id)).find((r) => r.id === item.latest_pricing_run_id) : undefined;

  const record: ApprovalRecord = {
    approved_at: now,
    price: input.approved_price,
    price_basis: suggestionCurrent && input.approved_price === aiPrice ? "suggestion" : "operator",
    suggestion_outdated: stale,
    acknowledged: checks.filter((c) => c.kind === "ack").map((c) => c.id),
    pricing_run_id: item.latest_pricing_run_id,
    snapshot: {
      title: item.title?.trim() ? item.title : item.quick_label,
      description: item.description,
      condition: item.condition,
      functional_status: item.functional_status,
      quantity: item.quantity,
      used_comparable_ids: stale ? [] : (latestRun?.output?.relevant_comp_ids ?? []),
    },
  };

  const updated = await setStatus(item, "approved", {
    title: item.title?.trim() ? item.title : item.quick_label,
    approved_price: input.approved_price,
    draft_price: null,
    approved_at: now,
    ai_price_at_approval: aiPrice,
    price_changed_by_operator: changed,
    approval_record: record,
    field_sources: sources,
  });
  await repo.insertRevisions([
    { item_id: item.id, field: "approved_price", old_value: item.approved_price, new_value: input.approved_price, source: "operator" },
    { item_id: item.id, field: "status", old_value: item.status, new_value: "approved", source: "operator" },
  ]);
  if (changed && aiPrice != null) {
    await log(item, "price_overridden", `Operator changed price from ${formatMoney(aiPrice)} to ${formatMoney(input.approved_price)}`);
  }
  const ackText = record.acknowledged.length ? ` · acknowledged: ${checks.filter((c) => c.kind === "ack").map((c) => c.label).join("; ")}` : "";
  await log(item, "item_approved", `${label(updated)} approved at ${formatMoney(input.approved_price)} (${record.price_basis === "operator" ? "operator-set price" : "suggested price"})${ackText}`, {
    approval: record,
  });
  return updated;
}

export async function reopenItem(ctx: RequestContext, itemId: string) {
  const item = await loadItem(ctx, itemId);
  if (item.status !== "approved") return item;
  const repo = await getRepo();
  // The approval record stays as history; the approved price becomes the working draft.
  const updated = await setStatus(item, "needs_review", { approved_at: null, draft_price: item.approved_price });
  await repo.insertRevisions([{ item_id: item.id, field: "status", old_value: "approved", new_value: "needs_review", source: "operator" }]);
  await log(item, "item_reopened", `${label(item)} reopened for editing (was approved at ${formatMoney(item.approved_price)})`);
  return updated;
}
