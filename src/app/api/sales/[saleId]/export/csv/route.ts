import { getRequestContext } from "@/lib/auth/context";
import { buildInventoryCsv, csvFilename } from "@/lib/csv";
import { getRepo } from "@/lib/db";
import { handle } from "@/lib/http";
import { loadSale } from "@/lib/services/items";

export async function GET(req: Request, ctx: RouteContext<"/api/sales/[saleId]/export/csv">) {
  return handle(async () => {
    const { saleId } = await ctx.params;
    const rc = await getRequestContext();
    const sale = await loadSale(rc, saleId);
    const repo = await getRepo();
    const onlyApproved = new URL(req.url).searchParams.get("scope") === "approved";
    const [items, comps] = await Promise.all([repo.listItems(sale.id), repo.listSaleComparables(sale.id)]);
    const rows = onlyApproved ? items.filter((i) => i.status === "approved") : items;
    const csv = buildInventoryCsv(sale, rows, comps);
    await repo.insertExport({ sale_id: sale.id, type: "csv", item_count: rows.length });
    await repo.logActivity({ workspace_id: rc.workspaceId, sale_id: sale.id, item_id: null, type: "export_csv", message: `Inventory CSV exported (${rows.length} items)`, metadata: {} });
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${csvFilename(sale.name)}"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
