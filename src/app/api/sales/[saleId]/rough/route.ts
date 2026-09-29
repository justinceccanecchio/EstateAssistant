import { z } from "zod";
import { getRepo } from "@/lib/db";
import { route, readJson } from "@/lib/http";
import { loadSale } from "@/lib/services/items";

const Schema = z
  .object({
    room: z.string().trim().max(80).nullable().optional(),
    category: z.string().trim().max(80).nullable().optional(),
    description: z.string().trim().min(1, "Describe what's there").max(300),
    count: z.number().int().min(1).max(100_000),
    low_each: z.number().min(0).max(1_000_000),
    high_each: z.number().min(0).max(1_000_000),
  })
  .refine((e) => e.high_each >= e.low_each, { message: "High must be at least low", path: ["high_each"] });

/** Walkthrough: a rough line like "about 200 books, $1–$3 each". */
export const POST = route<{ saleId: string }>({ perm: "estimates", write: true }, async ({ ctx, req, params }) => {
  const sale = await loadSale(ctx, params.saleId);
  const input = Schema.parse(await readJson(req));
  const repo = await getRepo();
  const entry = await repo.insertRow("rough_entries", { org_id: ctx.workspaceId, sale_id: sale.id, room: input.room || null, category: input.category || null, description: input.description, count: input.count, low_each: input.low_each, high_each: input.high_each });
  return { entry };
});
