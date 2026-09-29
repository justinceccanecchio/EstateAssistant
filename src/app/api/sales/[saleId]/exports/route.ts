import { z } from "zod";
import { getRepo } from "@/lib/db";
import { route, readJson } from "@/lib/http";
import { loadSale } from "@/lib/services/items";

const Body = z.object({ type: z.enum(["tags", "report_print", "evidence_report", "estimate_report", "settlement_print"]), item_count: z.number().int().min(0).max(1_000_000) });

/** Record that a printable export was requested (a print dialog opening isn't proof of printing). */
export const POST = route<{ saleId: string }>({ perm: "view" }, async ({ ctx, req, params }) => {
  const sale = await loadSale(ctx, params.saleId);
  const body = Body.parse(await readJson(req));
  const repo = await getRepo();
  const labels: Record<typeof body.type, string> = {
    tags: "Print requested: price tags",
    report_print: "Print requested: inventory report",
    evidence_report: "Print requested: pricing evidence report",
    estimate_report: "Print requested: client estimate",
    settlement_print: "Print requested: settlement report",
  };
  await repo.insertExport({ sale_id: sale.id, type: body.type === "estimate_report" || body.type === "settlement_print" ? "report_print" : body.type, item_count: body.item_count });
  await repo.logActivity({ workspace_id: ctx.workspaceId, sale_id: sale.id, item_id: null, type: `export_${body.type}`, message: `${labels[body.type]} (${body.item_count} items)`, metadata: { by: ctx.userId } });
  return { ok: true };
});
