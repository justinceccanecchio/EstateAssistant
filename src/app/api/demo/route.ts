import { getRepo } from "@/lib/db";
import { seedDemoSale } from "@/lib/db/seed";
import { route } from "@/lib/http";

/** Add the labeled sample sale to the current company (or return the existing one). */
export const POST = route({ perm: "manage_sales", write: true }, async ({ ctx }) => {
  const repo = await getRepo();
  const existing = (await repo.listSales(ctx.workspaceId)).find((s) => s.is_demo);
  if (existing) return { saleId: existing.id, created: false };
  const sale = await seedDemoSale(repo, ctx.workspaceId);
  return { saleId: sale.id, created: true };
});
