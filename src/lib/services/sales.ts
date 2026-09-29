import "server-only";
import type { RequestContext } from "../auth/context";
import { getRepo } from "../db";
import type { CreateSaleInput } from "../schemas";
import type { Sale } from "../types";

export async function createSale(ctx: RequestContext, input: CreateSaleInput & { mode?: Sale["mode"]; client_name?: string | null }): Promise<Sale> {
  const repo = await getRepo();
  const sale = await repo.createSale({ ...input, workspace_id: ctx.workspaceId });
  await repo.logActivity({
    workspace_id: ctx.workspaceId,
    sale_id: sale.id,
    item_id: null,
    type: "sale_created",
    message: `${sale.mode === "walkthrough" ? "Walkthrough estimate" : "Sale"} "${sale.name}" created`,
    metadata: { by: ctx.userId },
  });
  return sale;
}
