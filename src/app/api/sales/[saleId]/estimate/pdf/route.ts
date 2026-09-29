import { csvFilename } from "@/lib/csv";
import { getRepo } from "@/lib/db";
import { route } from "@/lib/http";
import { renderEstimatePdf } from "@/lib/pdf/estimate-report";
import { saleEstimate } from "@/lib/services/estimates";

export const maxDuration = 60;

export const GET = route<{ saleId: string }>({ perm: "estimates" }, async ({ ctx, params }) => {
  const est = await saleEstimate(ctx, params.saleId);
  const pdf = await renderEstimatePdf(est);
  const repo = await getRepo();
  await repo.insertExport({ sale_id: est.sale.id, type: "estimate_report", item_count: est.result.priced.count });
  await repo.logActivity({ workspace_id: ctx.workspaceId, sale_id: est.sale.id, item_id: null, type: "export_estimate", message: `Client estimate PDF downloaded (expected ${est.result.gross.expected})`, metadata: {} });
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${csvFilename(est.sale.name, "estimate").replace(/\.csv$/, ".pdf")}"`,
      "Cache-Control": "no-store",
    },
  });
});
