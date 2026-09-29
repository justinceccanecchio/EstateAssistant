import { route, readJson } from "@/lib/http";
import { UpdateComparableSchema } from "@/lib/schemas";
import { deleteComparable, updateComparable } from "@/lib/services/items";

type P = { itemId: string; compId: string };

export const PATCH = route<P>({ perm: "price", write: true }, async ({ ctx, req, params }) => {
  const patch = UpdateComparableSchema.parse(await readJson(req));
  return { comparable: await updateComparable(ctx, params.itemId, params.compId, patch) };
});

export const DELETE = route<P>({ perm: "price", write: true }, async ({ ctx, params }) => {
  await deleteComparable(ctx, params.itemId, params.compId);
  return { ok: true };
});
