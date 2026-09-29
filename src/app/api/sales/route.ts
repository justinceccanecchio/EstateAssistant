import { route, readJson } from "@/lib/http";
import { CreateSaleSchema } from "@/lib/schemas";
import { createSale } from "@/lib/services/sales";

export const POST = route({ perm: "manage_sales", write: true }, async ({ ctx, req }) => {
  const input = CreateSaleSchema.parse(await readJson(req));
  return { sale: await createSale(ctx, input) };
});
