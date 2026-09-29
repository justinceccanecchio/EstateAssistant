import { z } from "zod";
import { route, readJson } from "@/lib/http";
import { createLot } from "@/lib/services/settlement";

const Schema = z.object({
  name: z.string().trim().min(1, "Name the lot").max(120),
  disposition: z.enum(["bulk_sale", "buyout", "donation", "consignment"]),
  item_ids: z.array(z.string().max(100)).max(10_000).optional(),
  all_unsold: z.boolean().optional(),
  buyer: z.string().trim().max(160).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
});

export const POST = route<{ saleId: string }>({ perm: "manage_sales", write: true }, async ({ ctx, req, params }) => ({ lot: await createLot(ctx, params.saleId, Schema.parse(await readJson(req))) }));
