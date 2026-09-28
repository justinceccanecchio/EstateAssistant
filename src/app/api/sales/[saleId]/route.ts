import { getRequestContext } from "@/lib/auth/context";
import { getRepo } from "@/lib/db";
import { handle, readJson } from "@/lib/http";
import { UpdateSaleSchema } from "@/lib/schemas";
import { loadSale } from "@/lib/services/items";

export async function PATCH(req: Request, ctx: RouteContext<"/api/sales/[saleId]">) {
  return handle(async () => {
    const { saleId } = await ctx.params;
    const rc = await getRequestContext();
    const sale = await loadSale(rc, saleId);
    const patch = UpdateSaleSchema.parse(await readJson(req));
    const repo = await getRepo();
    return { sale: await repo.updateSale(sale.id, patch) };
  });
}

export async function DELETE(_req: Request, ctx: RouteContext<"/api/sales/[saleId]">) {
  return handle(async () => {
    const { saleId } = await ctx.params;
    const rc = await getRequestContext();
    const sale = await loadSale(rc, saleId);
    const repo = await getRepo();
    await repo.deleteSale(sale.id);
    return { ok: true };
  });
}
