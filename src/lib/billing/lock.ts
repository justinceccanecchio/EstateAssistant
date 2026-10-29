import "server-only";
import { randomUUID } from "node:crypto";
import { getRepo } from "../db";
import { ServiceError } from "../errors";

/** Long enough for a few Stripe calls; a crashed server's lease expires after this. */
export const BILLING_LOCK_TTL_MS = 120_000;

/**
 * Run a billing change for one company while holding a lease shared by every
 * server instance (stored in the database), so simultaneous requests on
 * different servers can't both act. A second request gets a clear "in
 * progress" answer instead of waiting.
 */
export async function withBillingLock<T>(orgId: string, fn: () => Promise<T>): Promise<T> {
  const repo = await getRepo();
  const key = `billing:${orgId}`;
  const holder = randomUUID();
  if (!(await repo.acquireLock(key, holder, BILLING_LOCK_TTL_MS))) {
    throw new ServiceError("A plan change for your business is already in progress. Wait a moment, then refresh.", 409, { code: "billing_in_progress" });
  }
  try {
    return await fn();
  } finally {
    await repo.releaseLock(key, holder).catch((err) => console.error("couldn't release billing lock", err));
  }
}
