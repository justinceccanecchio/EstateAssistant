/**
 * Run one task at a time per company within this server process, so a
 * "check the allowance, then enqueue" sequence can't interleave with another
 * request for the same company. (Across servers, the queue's per-company
 * concurrency and the check right before each run keep limits exact.)
 */
const tails = new Map<string, Promise<unknown>>();

export function withOrgLock<T>(orgId: string, fn: () => Promise<T>): Promise<T> {
  const prev = tails.get(orgId) ?? Promise.resolve();
  const run = prev.catch(() => undefined).then(fn);
  const tail = run.catch(() => undefined);
  tails.set(orgId, tail);
  void tail.then(() => {
    if (tails.get(orgId) === tail) tails.delete(orgId);
  });
  return run;
}
