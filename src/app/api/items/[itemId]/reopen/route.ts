import { route } from "@/lib/http";
import { reopenItem } from "@/lib/services/items";

export const POST = route<{ itemId: string }>({ perm: "approve", write: true }, async ({ ctx, params }) => ({ item: await reopenItem(ctx, params.itemId) }));
