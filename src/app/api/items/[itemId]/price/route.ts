import { route } from "@/lib/http";
import { generatePricing } from "@/lib/services/items";

export const maxDuration = 120;

export const POST = route<{ itemId: string }>({ perm: "price", write: true }, async ({ ctx, params }) => generatePricing(params.itemId, ctx));
