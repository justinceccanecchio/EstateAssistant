import { csvFilename } from "@/lib/csv";
import { getRepo } from "@/lib/db";
import { ServiceError } from "@/lib/errors";
import { route } from "@/lib/http";
import { renderSettlementPdf } from "@/lib/pdf/settlement-report";
import { settlement, settlementCsv, unsoldCsv } from "@/lib/services/settlement";

export const maxDuration = 60;

/** format: pdf | csv | unsold (CSV of what didn't sell). */
export const GET = route<{ saleId: string; format: string }>({ perm: "manage_sales" }, async ({ ctx, params }) => {
  const st = await settlement(ctx, params.saleId);
  const repo = await getRepo();
  const base = csvFilename(st.sale.name, params.format === "unsold" ? "unsold" : "settlement");
  let body: BodyInit;
  let type: string;
  let name = base;
  if (params.format === "pdf") {
    body = new Uint8Array(await renderSettlementPdf(st));
    type = "application/pdf";
    name = base.replace(/\.csv$/, ".pdf");
  } else if (params.format === "csv") {
    body = settlementCsv(st);
    type = "text/csv; charset=utf-8";
  } else if (params.format === "unsold") {
    body = unsoldCsv(st);
    type = "text/csv; charset=utf-8";
  } else throw new ServiceError("Unknown format.", 404);
  const exportType = params.format === "pdf" ? "settlement_pdf" : params.format === "csv" ? "settlement_csv" : "unsold_csv";
  await repo.insertExport({ sale_id: st.sale.id, type: exportType, item_count: st.records.length });
  return new Response(body, { headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
});
