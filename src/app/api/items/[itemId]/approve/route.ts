import { route, readJson } from "@/lib/http";
import { ApproveItemSchema } from "@/lib/schemas";
import { approveItem } from "@/lib/services/items";

export const POST = route<{ itemId: string }>({ perm: "approve", write: true }, async ({ ctx, req, params }) => {
  const input = ApproveItemSchema.parse(await readJson(req));
  return { item: await approveItem(ctx, params.itemId, input) };
});
