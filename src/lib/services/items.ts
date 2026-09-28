import "server-only";
import { randomUUID } from "node:crypto";
import { AiError, getAiProvider } from "../ai";
import { analysisToFields, AI_EDITABLE_FIELDS, normalizeAnalysis } from "../ai/normalize";
import { ANALYSIS_PROMPT_VERSION, PRICING_PROMPT_VERSION } from "../ai/prompts";
import type { RequestContext } from "../auth/context";
import { configuredProviders } from "../comps";
import { manualComparable } from "../comps/providers/manual";
import { getRepo, getStorage } from "../db";
import type { ItemPatch } from "../db/repository";
import { formatMoney, itemNumber, saleLocation } from "../format";
import { applyPricingGuardrails, evidenceWarnings, insufficientResult, rulesRecommendation, summarizeComparables } from "../pricing/engine";
import type { ComparableInput, UpdateItemInput } from "../schemas";
import { canTransition, isAnalysisInFlight, reviewStatusFor } from "../status";
import type { Comparable, FieldSource, Item, ItemStatus, PricingOutput, Sale } from "../types";
import { isDemoPath, loadImagesForAi } from "./photos";

export class ServiceError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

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

/* ------------------------------------------------------------------ */
/* Create / edit                                                       */
/* ------------------------------------------------------------------ */

export async function createItem(
  ctx: RequestContext,
  saleId: string,
  input: { client_request_id: string; quick_label?: string | null; operator_notes?: string | null; quantity?: number },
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
  });
  if (result.created) await log(result.item, "item_created", `${label(result.item)} created`);
  return result;
}

const TRACKED_FIELDS = [...AI_EDITABLE_FIELDS, "functional_status", "operator_notes", "quick_label", "approved_price"] as const;

/** Apply operator edits. Every change is recorded as a revision; AI drafts are never overwritten in history. */
export async function updateItemFields(ctx: RequestContext, itemId: string, input: UpdateItemInput): Promise<Item> {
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
    (patch as Record<string, unknown>)[field] = next === "" ? null : next;
    revisions.push({ field, old_value: prev ?? null, new_value: next ?? null });
    if ((AI_EDITABLE_FIELDS as readonly string[]).includes(field)) sources[field] = "operator";
  }
  if (!revisions.length) return item;

  patch.field_sources = sources;
  patch.edit_count = item.edit_count + revisions.length;
  if (item.status === "approved" && "approved_price" in patch) {
    patch.price_changed_by_operator = item.ai_price_at_approval != null && patch.approved_price !== item.ai_price_at_approval;
  }
  const updated = await repo.updateItem(item.id, patch);
  await repo.insertRevisions(revisions.map((r) => ({ ...r, item_id: item.id, source: "operator" as const })));
  for (const r of revisions) {
    if (r.field === "approved_price") {
      await log(item, "price_changed", `Approved price changed from ${formatMoney(r.old_value as number)} to ${formatMoney(r.new_value as number)}`);
    }
  }
  const other = revisions.filter((r) => r.field !== "approved_price");
  if (other.length) await log(item, "item_edited", `Edited ${other.map((r) => r.field.replace("_", " ")).join(", ")}`);
  return updated;
}

function normalizeValue(v: unknown) {
  if (v === "" || v === undefined) return "null";
  return JSON.stringify(v);
}

/** Operator confirms the AI draft as-is, so fields no longer show "AI draft". */
export async function acceptDraft(ctx: RequestContext, itemId: string) {
  const item = await loadItem(ctx, itemId);
  if (!item.ai_draft) throw new ServiceError("There is no AI draft to accept yet.");
  const repo = await getRepo();
  const sources = { ...item.field_sources };
  for (const f of AI_EDITABLE_FIELDS) if (sources[f] === "ai") sources[f] = "ai_accepted";
  const updated = await repo.updateItem(item.id, { field_sources: sources });
  await log(item, "draft_accepted", "AI draft accepted");
  return updated;
}

export async function deleteItem(ctx: RequestContext, itemId: string) {
  const item = await loadItem(ctx, itemId);
  const repo = await getRepo();
  const photos = await repo.listPhotos(item.id);
  await repo.deleteItem(item.id);
  const keys = photos.filter((p) => !isDemoPath(p.storage_path)).flatMap((p) => [p.storage_path, p.thumb_path].filter(Boolean) as string[]);
  await getStorage().remove(keys).catch(() => undefined);
}

/* ------------------------------------------------------------------ */
/* Photos                                                              */
/* ------------------------------------------------------------------ */

/** Reorder photos; the first photo is always the primary photo. */
export async function reorderPhotos(ctx: RequestContext, itemId: string, input: { order?: string[]; primary_photo_id?: string }) {
  const item = await loadItem(ctx, itemId);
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
  const repo = await getRepo();
  const photo = await repo.getPhoto(photoId);
  if (!photo || photo.item_id !== item.id) throw new ServiceError("Photo not found.", 404);
  await repo.deletePhoto(photo.id);
  if (!isDemoPath(photo.storage_path)) {
    await getStorage()
      .remove([photo.storage_path, photo.thumb_path].filter(Boolean) as string[])
      .catch(() => undefined);
  }
  const remaining = await repo.listPhotos(item.id);
  await repo.setPhotoPositions(item.id, remaining.map((p) => p.id));
  await repo.updateItem(item.id, { primary_photo_id: remaining[0]?.id ?? null });
  await log(item, "photo_deleted", "Photo removed");
}

/* ------------------------------------------------------------------ */
/* AI analysis                                                         */
/* ------------------------------------------------------------------ */

/**
 * Mark an item for analysis and create the run record. Idempotent: if an
 * analysis is already in flight, the existing run id is returned and no
 * second run starts. The caller schedules runAnalysis() after responding.
 */
export async function queueAnalysis(ctx: RequestContext, itemId: string): Promise<{ runId: string; alreadyRunning: boolean; item: Item }> {
  const item = await loadItem(ctx, itemId);
  const repo = await getRepo();
  if (isAnalysisInFlight(item) && item.current_analysis_run_id) {
    return { runId: item.current_analysis_run_id, alreadyRunning: true, item };
  }
  const photos = await repo.listPhotos(item.id);
  if (!photos.length) throw new ServiceError("Add at least one photo before analysis.");
  if (item.status === "approved") throw new ServiceError("Reopen this approved item before re-analyzing it.", 409);

  const provider = getAiProvider();
  const runId = randomUUID();
  const startedAt = new Date().toISOString();
  await repo.insertAnalysisRun({
    id: runId,
    item_id: item.id,
    operation: "item_analysis",
    provider: provider.name,
    model: provider.model,
    prompt_version: ANALYSIS_PROMPT_VERSION,
    status: "running",
    input_summary: { photo_count: Math.min(photos.length, 8), photo_ids: photos.slice(0, 8).map((p) => p.id), quick_label: item.quick_label },
    output: null,
    error: null,
    error_code: null,
    latency_ms: null,
    input_tokens: null,
    output_tokens: null,
    estimated_cost_usd: null,
    started_at: startedAt,
    completed_at: null,
  });
  const updated = await setStatus(item, "analyzing", {
    ai_status: "queued",
    ai_error: null,
    current_analysis_run_id: runId,
    analysis_started_at: startedAt,
  });
  return { runId, alreadyRunning: false, item: updated };
}

/**
 * Execute an analysis run. Always ends with the item in a reviewable state
 * or an explicit error state — never silently dropped. A run that is no
 * longer the item's current run (superseded by a retry) is discarded.
 */
export async function runAnalysis(itemId: string, runId: string): Promise<void> {
  const repo = await getRepo();
  const started = Date.now();
  let item = await repo.getItem(itemId);
  if (!item || item.current_analysis_run_id !== runId) return;
  item = await repo.updateItem(item.id, { ai_status: "running" });

  try {
    const workspace = await repo.getWorkspace(item.workspace_id);
    if ((workspace.settings.simulate_ai_failures ?? 0) > 0) {
      await repo.updateWorkspaceSettings(workspace.id, { simulate_ai_failures: (workspace.settings.simulate_ai_failures ?? 1) - 1 });
      throw new AiError("simulated");
    }

    const photos = await repo.listPhotos(item.id);
    const images = await loadImagesForAi(photos);
    if (!images.length) throw new AiError("no_photos");

    const provider = getAiProvider();
    const result = await provider.analyzeItem({
      images,
      hints: { quick_label: item.quick_label, operator_notes: item.operator_notes, quantity: item.quantity },
    });
    let analysis;
    try {
      analysis = normalizeAnalysis(result.output);
    } catch (err) {
      throw new AiError("malformed", err instanceof Error ? err.message : undefined);
    }

    // Re-read: the operator may have edited fields while the AI was working.
    const fresh = await repo.getItem(item.id);
    if (!fresh || fresh.current_analysis_run_id !== runId) return;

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
    const updated = await repo.updateItem(fresh.id, {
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
      ai_status: "succeeded",
      ai_error: null,
      ai_completed_at: completedAt,
      // Status stays "analyzing" until comparables + pricing below finish,
      // so the UI never shows a half-finished draft as reviewable.
    });
    await repo.insertRevisions(revisions.map((r) => ({ ...r, item_id: item!.id, source: "ai" as const })));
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
    await log(updated, "analysis_completed", `AI analysis completed: "${analysis.title}"`, { run_id: runId, provider: provider.name });

    // Continue the pipeline: external comparables (if configured), then pricing.
    try {
      await autoSearchComparables(updated).catch((err) => console.error("auto comps failed", err));
      await generatePricing(updated.id, undefined, { finalizeAnalysis: true });
    } catch (err) {
      console.error("auto pricing failed", err);
    } finally {
      // Guarantee the item never stays stuck in "analyzing".
      const final = await repo.getItem(updated.id);
      if (final && final.status === "analyzing" && final.current_analysis_run_id === runId) {
        await repo.updateItem(final.id, { status: "needs_review" });
      }
    }
  } catch (err) {
    const aiErr = err instanceof AiError ? err : new AiError("unknown", err instanceof Error ? err.message : String(err));
    console.error(`analysis failed for item ${itemId}:`, aiErr.code, aiErr.message);
    const current = await repo.getItem(itemId);
    await repo
      .updateAnalysisRun(runId, {
        status: "failed",
        error: aiErr.message.slice(0, 1000),
        error_code: aiErr.code,
        latency_ms: Date.now() - started,
        completed_at: new Date().toISOString(),
      })
      .catch(() => undefined);
    if (current && current.current_analysis_run_id === runId) {
      await repo.updateItem(current.id, { status: "error", ai_status: "failed", ai_error: aiErr.userMessage });
      await log(current, "analysis_failed", `AI analysis failed: ${aiErr.userMessage}`, { run_id: runId, code: aiErr.code });
    }
  }
}

/* ------------------------------------------------------------------ */
/* Comparables                                                         */
/* ------------------------------------------------------------------ */

export async function addManualComparable(ctx: RequestContext, itemId: string, input: ComparableInput): Promise<Comparable> {
  const item = await loadItem(ctx, itemId);
  const repo = await getRepo();
  const [comp] = await repo.addComparables([{ ...manualComparable(input), item_id: item.id }]);
  await log(item, "comparable_added", `Comparable added: ${input.source_name}, ${input.price_type} ${formatMoney(input.price)}`);
  return comp;
}

export async function updateComparable(ctx: RequestContext, itemId: string, compId: string, patch: Partial<Comparable>) {
  const item = await loadItem(ctx, itemId);
  const repo = await getRepo();
  const comps = await repo.listComparables(item.id);
  const comp = comps.find((c) => c.id === compId);
  if (!comp) throw new ServiceError("Comparable not found.", 404);
  // A web-search lead with an unknown price type cannot be included until classified.
  const nextType = patch.price_type ?? comp.price_type;
  if (patch.included && nextType === "unknown") throw new ServiceError("Mark this comparable as an asking or sold price before using it.");
  if (patch.included && (patch.price ?? comp.price) == null) throw new ServiceError("Enter the price before using this comparable.");
  const updated = await repo.updateComparable(comp.id, patch);
  if (patch.included !== undefined && patch.included !== comp.included) {
    await log(item, "comparable_selection", `${patch.included ? "Included" : "Excluded"} comparable "${comp.title.slice(0, 60)}"`);
  }
  return updated;
}

export async function deleteComparable(ctx: RequestContext, itemId: string, compId: string) {
  const item = await loadItem(ctx, itemId);
  const repo = await getRepo();
  const comps = await repo.listComparables(item.id);
  if (!comps.some((c) => c.id === compId)) throw new ServiceError("Comparable not found.", 404);
  await repo.deleteComparable(compId);
  await log(item, "comparable_removed", "Comparable removed");
}

export interface CompSearchResult {
  added: number;
  providers: { id: string; name: string; added: number; error: string | null }[];
}

export async function searchComparables(ctx: RequestContext, itemId: string, terms?: string[]): Promise<CompSearchResult> {
  const item = await loadItem(ctx, itemId);
  return runComparableSearch(item, terms);
}

async function autoSearchComparables(item: Item) {
  if (!configuredProviders().length || !item.search_terms.length) return;
  const repo = await getRepo();
  const existing = await repo.listComparables(item.id);
  if (existing.some((c) => c.source_type !== "manual")) return; // already searched once
  await runComparableSearch(item);
}

async function runComparableSearch(item: Item, terms?: string[]): Promise<CompSearchResult> {
  const repo = await getRepo();
  const providers = configuredProviders();
  const searchTerms = (terms?.length ? terms : item.search_terms).filter(Boolean);
  if (!searchTerms.length && item.title) searchTerms.push(item.title);
  const existing = await repo.listComparables(item.id);
  const seen = new Set(existing.map((c) => c.external_id ?? c.url).filter(Boolean));
  const result: CompSearchResult = { added: 0, providers: [] };
  for (const p of providers) {
    try {
      const found = await p.search({ terms: searchTerms, item, limit: 8 });
      const fresh = found.filter((c) => {
        const key = c.external_id ?? c.url;
        if (key && seen.has(key)) return false;
        if (key) seen.add(key);
        return true;
      });
      const created = await repo.addComparables(fresh.map((c) => ({ ...c, item_id: item.id })));
      result.added += created.length;
      result.providers.push({ id: p.id, name: p.status().name, added: created.length, error: null });
      if (created.length) await log(item, "comparables_found", `${created.length} comparable${created.length === 1 ? "" : "s"} found via ${p.status().name}`);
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
 * Produce a price recommendation from the item's comparables. With no
 * usable comparables this returns "insufficient" WITHOUT calling the AI,
 * so nothing can be invented. AI output always passes through guardrails;
 * if the AI fails, the rules engine result is used and labeled as such.
 */
export async function generatePricing(
  itemId: string,
  ctx?: RequestContext,
  opts: { finalizeAnalysis?: boolean } = {},
): Promise<{ item: Item; pricing: PricingOutput; provider: string }> {
  const repo = await getRepo();
  const item = ctx ? await loadItem(ctx, itemId) : await repo.getItem(itemId);
  if (!item) throw new ServiceError("Item not found.", 404);
  const sale = await repo.getSale(item.workspace_id, item.sale_id);
  const comps = await repo.listComparables(item.id);
  const summary = summarizeComparables(comps);
  const started = Date.now();

  let pricing: PricingOutput;
  let providerName = "rules";
  let model: string | null = "rules-engine";
  let usage: { input_tokens: number | null; output_tokens: number | null; estimated_cost_usd: number | null } | null = null;
  let aiFailure: string | null = null;

  if (summary.usable.length === 0) {
    pricing = insufficientResult(item, comps, evidenceWarnings(item, summary));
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
    } catch (err) {
      aiFailure = err instanceof AiError ? err.userMessage : "AI pricing failed.";
      pricing = rulesRecommendation(item, comps);
      pricing.warnings.unshift("AI pricing was unavailable, so this range was calculated directly from your comparables.");
    }
  }

  const run = await repo.insertPricingRun({
    item_id: item.id,
    provider: providerName,
    model,
    prompt_version: PRICING_PROMPT_VERSION,
    status: "succeeded",
    comparable_ids: comps.map((c) => c.id),
    output: pricing,
    error: aiFailure,
    latency_ms: Date.now() - started,
    input_tokens: usage?.input_tokens ?? null,
    output_tokens: usage?.output_tokens ?? null,
    estimated_cost_usd: usage?.estimated_cost_usd ?? null,
  });

  const patch: ItemPatch = {
    suggested_low: pricing.suggested_low,
    suggested_high: pricing.suggested_high,
    suggested_tag_price: pricing.suggested_tag_price,
    evidence_quality: pricing.evidence_quality,
    pricing_rationale: pricing.rationale,
    pricing_warnings: pricing.warnings,
    latest_pricing_run_id: run.id,
    specialist_review: item.specialist_review || pricing.specialist_review_recommended,
  };
  if (!item.specialist_review && pricing.specialist_review_recommended) {
    patch.specialist_review_reason = "Pricing review suggests value could vary more than comparables show.";
  }
  if (item.status !== "approved" && (item.status !== "analyzing" || opts.finalizeAnalysis)) {
    patch.status = reviewStatusFor({ specialist_review: patch.specialist_review!, suggested_tag_price: pricing.suggested_tag_price }, pricing.evidence_quality);
  }
  const updated = await repo.updateItem(item.id, patch);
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

export async function approveItem(ctx: RequestContext, itemId: string, input: { approved_price: number; acknowledged_missing_info?: boolean }) {
  const item = await loadItem(ctx, itemId);
  if (item.status === "analyzing") throw new ServiceError("Wait for analysis to finish before approving.", 409);
  if (!item.title?.trim() && !item.quick_label?.trim()) throw new ServiceError("Give the item a title before approving.");
  const repo = await getRepo();
  const aiPrice = item.suggested_tag_price;
  const changed = aiPrice != null ? input.approved_price !== aiPrice : null;
  const now = new Date().toISOString();
  const sources = { ...item.field_sources };
  for (const f of AI_EDITABLE_FIELDS) if (sources[f] === "ai") sources[f] = "ai_accepted";

  const updated = await setStatus(item, "approved", {
    title: item.title?.trim() ? item.title : item.quick_label,
    approved_price: input.approved_price,
    approved_at: now,
    ai_price_at_approval: aiPrice,
    price_changed_by_operator: changed,
    field_sources: sources,
  });
  await repo.insertRevisions([
    { item_id: item.id, field: "approved_price", old_value: item.approved_price, new_value: input.approved_price, source: "operator" },
    { item_id: item.id, field: "status", old_value: item.status, new_value: "approved", source: "operator" },
  ]);
  if (changed && aiPrice != null) {
    await log(item, "price_overridden", `Operator changed price from ${formatMoney(aiPrice)} to ${formatMoney(input.approved_price)}`);
  }
  await log(item, "item_approved", `${label(updated)} approved at ${formatMoney(input.approved_price)}`, {
    acknowledged_missing_info: input.acknowledged_missing_info ?? false,
  });
  return updated;
}

export async function reopenItem(ctx: RequestContext, itemId: string) {
  const item = await loadItem(ctx, itemId);
  if (item.status !== "approved") return item;
  const repo = await getRepo();
  const updated = await setStatus(item, "needs_review", { approved_at: null });
  await repo.insertRevisions([{ item_id: item.id, field: "status", old_value: "approved", new_value: "needs_review", source: "operator" }]);
  await log(item, "item_reopened", `${label(item)} reopened for editing`);
  return updated;
}
