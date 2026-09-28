import { getRequestContext } from "@/lib/auth/context";
import { csvFilename } from "@/lib/csv";
import { getRepo } from "@/lib/db";
import { handle } from "@/lib/http";
import { renderInventoryPdf } from "@/lib/pdf/inventory-report";
import { loadSale } from "@/lib/services/items";

export const maxDuration = 60;

export async function GET(req: Request, ctx: RouteContext<"/api/sales/[saleId]/export/pdf">) {
  return handle(async () => {
    const { saleId } = await ctx.params;
    const rc = await getRequestContext();
    const sale = await loadSale(rc, saleId);
    const repo = await getRepo();
    const includeNotes = new URL(req.url).searchParams.get("notes") === "1";
    const [items, photos] = await Promise.all([repo.listItems(sale.id), repo.listSalePhotos(sale.id)]);
    const pdf = await renderInventoryPdf(sale, items, photos, { includeNotes });
    const approvedCount = items.filter((i) => i.status === "approved").length;
    await repo.insertExport({ sale_id: sale.id, type: "report_pdf", item_count: approvedCount });
    await repo.logActivity({ workspace_id: rc.workspaceId, sale_id: sale.id, item_id: null, type: "export_pdf", message: `Inventory PDF exported (${approvedCount} items)`, metadata: {} });
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${csvFilename(sale.name, "report").replace(/\.csv$/, ".pdf")}"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
