import { getRequestContext } from "@/lib/auth/context";
import { getRepo } from "@/lib/db";
import { seedDemoSale } from "@/lib/db/seed";
import { handle } from "@/lib/http";

/** Create the demo sale (or return the existing one). Works with either backend. */
export async function POST() {
  return handle(async () => {
    const ctx = await getRequestContext();
    const repo = await getRepo();
    const existing = (await repo.listSales(ctx.workspaceId)).find((s) => s.is_demo);
    if (existing) return { saleId: existing.id, created: false };
    const sale = await seedDemoSale(repo, ctx.workspaceId);
    return { saleId: sale.id, created: true };
  });
}
