import { getRepo } from "@/lib/db";
import { ServiceError } from "@/lib/errors";
import { route } from "@/lib/http";
import { loadSale } from "@/lib/services/items";

export const DELETE = route<{ saleId: string; entryId: string }>({ perm: "estimates", write: true }, async ({ ctx, params }) => {
  const sale = await loadSale(ctx, params.saleId);
  const repo = await getRepo();
  const entry = await repo.getRow("rough_entries", params.entryId);
  if (!entry || entry.sale_id !== sale.id) throw new ServiceError("Not found.", 404);
  await repo.deleteRows("rough_entries", { id: entry.id });
  return { ok: true };
});
