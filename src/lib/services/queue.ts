import "server-only";
import { PLANS } from "@/config/plans";
import { getRepo } from "../db";
import { billingEnabled, env } from "../env";
import type { AnalysisJob } from "../types";
import { FREE_LIMIT_MESSAGE } from "@/config/plans";
import { freeItemAvailableFor } from "../billing/entitlements";
import { releaseQueuedRun, runAnalysis } from "./items";

/** Errors worth retrying automatically (the service was busy or unreachable). */
const RETRYABLE = new Set(["rate_limit", "timeout", "unavailable"]);
const BACKOFF_MS = [30_000, 120_000, 300_000];

async function concurrencyLimits(): Promise<Record<string, number>> {
  const repo = await getRepo();
  const limits: Record<string, number> = {};
  // With billing off every business gets the standard concurrency; plans set it when billing is on.
  for (const ws of await repo.listWorkspaces()) limits[ws.id] = ws.is_demo || !billingEnabled() ? PLANS.business.concurrency : (PLANS[ws.plan] ?? PLANS.trial).concurrency;
  return limits;
}

/** Run one claimed job to completion and record the outcome. */
export async function processJob(job: AnalysisJob): Promise<AnalysisJob["status"]> {
  const repo = await getRepo();
  if (!job.run_id) {
    await repo.updateRow("analysis_jobs", job.id, { status: "failed", last_error: "Job has no run id" });
    return "failed";
  }
  // Free start: re-check right before running (exact, since free companies run one analysis at a time).
  const company = await repo.getWorkspace(job.org_id);
  if (company && !(await freeItemAvailableFor(company, job.item_id))) {
    await releaseQueuedRun(job.item_id, job.run_id, FREE_LIMIT_MESSAGE);
    await repo.updateRow("analysis_jobs", job.id, { status: "canceled", locked_until: null, last_error: "Free items used" });
    return "canceled";
  }
  const outcome = await runAnalysis(job.item_id, job.run_id, { canRetry: (code) => RETRYABLE.has(code) && job.attempts < job.max_attempts });
  if (outcome === "retry") {
    const delay = BACKOFF_MS[Math.min(job.attempts - 1, BACKOFF_MS.length - 1)];
    await repo.updateRow("analysis_jobs", job.id, { status: "queued", locked_until: null, run_after: new Date(Date.now() + delay).toISOString(), last_error: "Temporary AI problem — retrying" });
    return "queued";
  }
  const status = outcome === "succeeded" ? "succeeded" : outcome === "superseded" ? "canceled" : "failed";
  await repo.updateRow("analysis_jobs", job.id, { status, locked_until: null, last_error: outcome === "failed" ? "Analysis failed" : null });
  return status;
}

/** Claim a specific job and run it now (tests, and single-item "analyze now"). */
export async function runJobNow(jobId: string): Promise<AnalysisJob["status"]> {
  const repo = await getRepo();
  const job = await repo.getRow("analysis_jobs", jobId);
  if (!job || job.status !== "queued") return job?.status ?? "canceled";
  const claimed = await repo.updateRow("analysis_jobs", job.id, {
    status: "running",
    attempts: job.attempts + 1,
    locked_until: new Date(Date.now() + env.analysisStaleMs).toISOString(),
  });
  return processJob(claimed);
}

let draining: Promise<number> | null = null;

/**
 * Process queued jobs until none are runnable or the deadline passes. Safe
 * to call from many places at once: claims are atomic in the database, and
 * each company's concurrency limit is respected across all servers.
 */
export function drainQueue(opts: { deadlineMs?: number; maxJobs?: number } = {}): Promise<number> {
  // One drain loop per server process at a time; extra calls share it.
  draining ??= (async () => {
    const deadline = Date.now() + (opts.deadlineMs ?? 50_000);
    const maxJobs = opts.maxJobs ?? Number.POSITIVE_INFINITY;
    const repo = await getRepo();
    const limits = await concurrencyLimits();
    let processed = 0;
    const worker = async () => {
      while (Date.now() < deadline && processed < maxJobs) {
        const now = new Date();
        const job = await repo.claimNextJob(now.toISOString(), new Date(now.getTime() + env.analysisStaleMs).toISOString(), limits, 2);
        if (!job) return;
        processed += 1;
        try {
          await processJob(job);
        } catch (err) {
          console.error("queue job crashed", job.id, err);
          await repo.updateRow("analysis_jobs", job.id, { status: "queued", locked_until: null, run_after: new Date(Date.now() + 60_000).toISOString(), last_error: "Worker error — retrying" }).catch(() => undefined);
        }
      }
    };
    await Promise.all(Array.from({ length: env.queueWorkers }, worker));
    return processed;
  })().finally(() => {
    draining = null;
  });
  return draining;
}

export interface QueueProgress {
  queued: number;
  running: number;
  done: number;
  failed: number;
  total: number;
  paused: boolean;
}

/** Progress for a sale's recent analysis work ("412 of 1,300 analyzed"). */
export async function saleQueueProgress(saleId: string, paused: boolean): Promise<QueueProgress> {
  const repo = await getRepo();
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const jobs = await repo.selectRows("analysis_jobs", { match: { sale_id: saleId }, gte: { field: "created_at", value: since } });
  const count = (s: AnalysisJob["status"]) => jobs.filter((j) => j.status === s).length;
  const queued = count("queued");
  const running = count("running");
  const done = count("succeeded");
  const failed = count("failed");
  return { queued, running, done, failed, total: queued + running + done + failed, paused };
}
