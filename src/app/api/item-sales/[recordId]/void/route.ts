import { route } from "@/lib/http";
import { voidSale } from "@/lib/services/selling";

export const POST = route<{ recordId: string }>({ perm: "sell", write: true }, async ({ ctx, params }) => ({ record: await voidSale(ctx, params.recordId) }));
