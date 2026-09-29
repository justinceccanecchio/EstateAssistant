import { route, readJson } from "@/lib/http";
import { ComparableInputSchema } from "@/lib/schemas";
import { addManualComparable } from "@/lib/services/items";

export const POST = route<{ itemId: string }>({ perm: "price", write: true }, async ({ ctx, req, params }) => {
  const input = ComparableInputSchema.parse(await readJson(req));
  const comparable = await addManualComparable(ctx, params.itemId, input);
  return Response.json({ comparable }, { status: 201 });
});
