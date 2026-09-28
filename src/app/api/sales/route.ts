import { getRequestContext } from "@/lib/auth/context";
import { getRepo } from "@/lib/db";
import { handle, readJson } from "@/lib/http";
import { CreateSaleSchema } from "@/lib/schemas";

export async function POST(req: Request) {
  return handle(async () => {
    const ctx = await getRequestContext();
    const input = CreateSaleSchema.parse(await readJson(req));
    const repo = await getRepo();
    const sale = await repo.createSale({ ...input, workspace_id: ctx.workspaceId });
    await repo.logActivity({ workspace_id: ctx.workspaceId, sale_id: sale.id, item_id: null, type: "sale_created", message: `Sale "${sale.name}" created`, metadata: {} });
    return { sale };
  });
}
