import { z } from "zod";
import { csvToItems } from "@/lib/csv-import";
import { getRepo } from "@/lib/db";
import { ServiceError } from "@/lib/errors";
import { route, readJson } from "@/lib/http";
import { loadSale } from "@/lib/services/items";

const Schema = z.object({ csv: z.string().max(5_000_000), dry_run: z.boolean().optional() });

/**
 * Import items from a spreadsheet. Prices come in as DRAFT prices—someone
 * still reviews and approves them—so imported numbers are never presented
 * as approved or researched.
 */
export const POST = route<{ saleId: string }>({ perm: "manage_sales", write: true }, async ({ ctx, req, params }) => {
  const sale = await loadSale(ctx, params.saleId);
  const { csv, dry_run } = Schema.parse(await readJson(req));
  const parsed = csvToItems(csv);
  if (!parsed.rows.length) throw new ServiceError(parsed.errors[0]?.error ?? "No rows to import.", 400, { errors: parsed.errors });
  if (dry_run) return { preview: parsed.rows.slice(0, 20), count: parsed.rows.length, errors: parsed.errors };
  const repo = await getRepo();
  const created = [];
  for (let i = 0; i < parsed.rows.length; i += 500) {
    created.push(
      ...(await repo.createItems(
        sale.id,
        sale.workspace_id,
        parsed.rows.slice(i, i + 500).map((r) => ({
          client_request_id: null,
          quick_label: r.title.slice(0, 120),
          quantity: r.quantity,
          location: r.location,
          operator_notes: r.notes,
          fields: {
            title: r.title,
            category: r.category,
            draft_price: r.price,
            status: r.price != null ? "ready" : "draft",
            field_sources: { title: "operator", ...(r.category ? { category: "operator" } : {}) },
          },
        })),
      )),
    );
  }
  await repo.logActivity({ workspace_id: sale.workspace_id, sale_id: sale.id, item_id: null, type: "csv_import", message: `Imported ${created.length} items from a spreadsheet`, metadata: { by: ctx.userId, skipped: parsed.errors.length } });
  return { created: created.length, errors: parsed.errors };
});
