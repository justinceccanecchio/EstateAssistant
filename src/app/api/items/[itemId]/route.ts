import { getRepo } from "@/lib/db";
import { route, readJson } from "@/lib/http";
import { UpdateItemSchema } from "@/lib/schemas";
import { deleteItem, loadItem, updateItemFields } from "@/lib/services/items";

type P = { itemId: string };

export const GET = route<P>({ perm: "view" }, async ({ ctx, params }) => {
  const item = await loadItem(ctx, params.itemId);
  const repo = await getRepo();
  const [photos, comparables] = await Promise.all([repo.listPhotos(item.id), repo.listComparables(item.id)]);
  return { item, photos, comparables };
});

/** Field-level permissions (e.g. staff may only change capture fields) are checked in the service. */
export const PATCH = route<P>({ perm: "capture", write: true }, async ({ ctx, req, params }) => {
  const input = UpdateItemSchema.parse(await readJson(req));
  return { item: await updateItemFields(ctx, params.itemId, input) };
});

export const DELETE = route<P>({ perm: "edit_items", write: true }, async ({ ctx, params }) => {
  await deleteItem(ctx, params.itemId);
  return { ok: true };
});
