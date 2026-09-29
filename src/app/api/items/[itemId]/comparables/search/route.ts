import { z } from "zod";
import { route } from "@/lib/http";
import { searchComparables } from "@/lib/services/items";

export const maxDuration = 60;

const Body = z.object({ terms: z.array(z.string().trim().max(100)).max(5).optional() });

/** Search configured external sources (official APIs) and the company's own sold history. */
export const POST = route<{ itemId: string }>({ perm: "price", write: true }, async ({ ctx, req, params }) => {
  const body = Body.parse(await req.json().catch(() => ({})));
  return await searchComparables(ctx, params.itemId, body.terms);
});
