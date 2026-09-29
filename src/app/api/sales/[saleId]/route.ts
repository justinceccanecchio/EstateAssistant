import { getRepo } from "@/lib/db";
import { route, readJson } from "@/lib/http";
import { definedOnly, UpdateSaleSchema } from "@/lib/schemas";
import { deleteSale, loadSale, ServiceError } from "@/lib/services/items";

type P = { saleId: string };

/** Partial update: omitted fields are left unchanged; dates are validated against the merged values. */
export const PATCH = route<P>({ perm: "manage_sales", write: true }, async ({ ctx, req, params }) => {
  const sale = await loadSale(ctx, params.saleId);
  const patch = definedOnly(UpdateSaleSchema.parse(await readJson(req)));
  const start = patch.start_date !== undefined ? patch.start_date : sale.start_date;
  const end = patch.end_date !== undefined ? patch.end_date : sale.end_date;
  if (start && end && end < start) throw new ServiceError("end_date: End date must be on or after the start date");
  const repo = await getRepo();
  return { sale: await repo.updateSale(sale.id, patch) };
});

/** Delete a sale, its items, and its stored photo files. */
export const DELETE = route<P>({ perm: "delete_sales", write: true }, async ({ ctx, params }) => {
  await deleteSale(ctx, params.saleId);
  return { ok: true };
});
