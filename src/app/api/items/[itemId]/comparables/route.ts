import { getRequestContext } from "@/lib/auth/context";
import { handle, readJson } from "@/lib/http";
import { ComparableInputSchema } from "@/lib/schemas";
import { addManualComparable } from "@/lib/services/items";

export async function POST(req: Request, ctx: RouteContext<"/api/items/[itemId]/comparables">) {
  return handle(async () => {
    const { itemId } = await ctx.params;
    const input = ComparableInputSchema.parse(await readJson(req));
    const comparable = await addManualComparable(await getRequestContext(), itemId, input);
    return Response.json({ comparable }, { status: 201 });
  });
}
