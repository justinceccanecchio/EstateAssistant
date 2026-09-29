import { getRepo } from "@/lib/db";
import { route } from "@/lib/http";
import { loadItem } from "@/lib/services/items";

const ACTIVE_MS = 90_000;

/**
 * Soft edit presence: heartbeat while an item is open. Returns who else has
 * it open, so two people pricing the same shelf see each other. Not a lock.
 */
export const POST = route<{ itemId: string }>({ perm: "view" }, async ({ ctx, params }) => {
  const item = await loadItem(ctx, params.itemId);
  const repo = await getRepo();
  const now = Date.now();
  const other = item.editing_by && item.editing_by !== ctx.userId && item.editing_at && now - new Date(item.editing_at).getTime() < ACTIVE_MS ? item.editing_by : null;
  // Only claim presence if nobody else is active (the first person keeps it; others are warned).
  if (!other) await repo.updateItems([item.id], { editing_by: ctx.userId, editing_at: new Date(now).toISOString() });
  if (!other) return { other: null };
  const user = await repo.getRow("users", other);
  return { other: { name: user?.name ?? "A teammate", since: item.editing_at } };
});

export const DELETE = route<{ itemId: string }>({ perm: "view" }, async ({ ctx, params }) => {
  const item = await loadItem(ctx, params.itemId);
  if (item.editing_by === ctx.userId) (await getRepo()).updateItems([item.id], { editing_by: null, editing_at: null });
  return { ok: true };
});
