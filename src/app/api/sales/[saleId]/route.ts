import { getRequestContext } from "@/lib/auth/context";
import { getRepo } from "@/lib/db";
import { handle, readJson } from "@/lib/http";
import { definedOnly, UpdateSaleSchema } from "@/lib/schemas";
import { deleteSale, loadSale, ServiceError } from "@/lib/services/items";

/** Partial update: omitted fields are left unchanged; dates are validated against the merged values. */
export async function PATCH(req: Request, ctx: RouteContext<"/api/sales/[saleId]">) {
  return handle(async () => {
    const { saleId } = await ctx.params;
    const rc = await getRequestContext();
    const sale = await loadSale(rc, saleId);
    const patch = definedOnly(UpdateSaleSchema.parse(await readJson(req)));
    const start = patch.start_date !== undefined ? patch.start_date : sale.start_date;
    const end = patch.end_date !== undefined ? patch.end_date : sale.end_date;
    if (start && end && end < start) throw new ServiceError("end_date: End date must be on or after the start date");
    const repo = await getRepo();
    return { sale: await repo.updateSale(sale.id, patch) };
  });
}

/** Delete a sale, its items, and its stored photo files. */
export async function DELETE(_req: Request, ctx: RouteContext<"/api/sales/[saleId]">) {
  return handle(async () => {
    const { saleId } = await ctx.params;
    await deleteSale(await getRequestContext(), saleId);
    return { ok: true };
  });
}
