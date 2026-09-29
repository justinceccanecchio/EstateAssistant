import { z } from "zod";
import { route, readJson } from "@/lib/http";
import { updateLot } from "@/lib/services/settlement";

const Schema = z.object({
  close: z.boolean().optional(),
  dissolve: z.boolean().optional(),
  amount: z.number().min(0).max(10_000_000).nullable().optional(),
  buyer: z.string().trim().max(160).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
});

export const PATCH = route<{ saleId: string; lotId: string }>({ perm: "manage_sales", write: true }, async ({ ctx, req, params }) => ({ lot: await updateLot(ctx, params.saleId, params.lotId, Schema.parse(await readJson(req))) }));
