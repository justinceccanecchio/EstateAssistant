import { route } from "@/lib/http";
import { acceptDraft } from "@/lib/services/items";

export const POST = route<{ itemId: string }>({ perm: "edit_items", write: true }, async ({ ctx, params }) => ({ item: await acceptDraft(ctx, params.itemId) }));
