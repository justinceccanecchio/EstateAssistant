import { z } from "zod";
import { getRequestContext } from "@/lib/auth/context";
import { getRepo } from "@/lib/db";
import { handle, readJson } from "@/lib/http";
import { loadSale } from "@/lib/services/items";

const Body = z.object({ type: z.enum(["tags", "report_print", "evidence_report"]), item_count: z.number().int().min(0).max(100000) });

/** Record that a printable export was produced (for the activity history). */
export async function POST(req: Request, ctx: RouteContext<"/api/sales/[saleId]/exports">) {
  return handle(async () => {
    const { saleId } = await ctx.params;
    const rc = await getRequestContext();
    const sale = await loadSale(rc, saleId);
    const body = Body.parse(await readJson(req));
    const repo = await getRepo();
    await repo.insertExport({ sale_id: sale.id, type: body.type, item_count: body.item_count });
    // A print dialog opening doesn't prove anything was printed, so this is recorded as a request.
    const label = body.type === "tags" ? "Print requested: price tags" : body.type === "evidence_report" ? "Print requested: pricing evidence report" : "Print requested: inventory report";
    await repo.logActivity({ workspace_id: rc.workspaceId, sale_id: sale.id, item_id: null, type: `export_${body.type}`, message: `${label} (${body.item_count} items)`, metadata: {} });
    return { ok: true };
  });
}
