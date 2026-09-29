import { z } from "zod";
import { route, readJson } from "@/lib/http";
import { markSold } from "@/lib/services/selling";

const Schema = z.object({
  quantity: z.number().int().min(1).max(10_000).default(1),
  discount_pct: z.number().min(0).max(100).default(0),
  sold_price: z.number().min(0).max(10_000_000).nullable().optional(),
  payment_method: z.enum(["cash", "card", "other"]),
  sale_day: z.number().int().min(1).max(14),
  override_hold: z.boolean().optional(),
});

export const POST = route<{ itemId: string }>({ perm: "sell", write: true }, async ({ ctx, req, params }) => markSold(ctx, params.itemId, Schema.parse(await readJson(req))));
