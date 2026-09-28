import { getRequestContext } from "@/lib/auth/context";
import { getRepo } from "@/lib/db";
import { handle, readJson } from "@/lib/http";
import { CreateItemSchema } from "@/lib/schemas";
import { createItem, loadSale } from "@/lib/services/items";

/** Create an item. Idempotent on client_request_id, so retries never duplicate. */
export async function POST(req: Request, ctx: RouteContext<"/api/sales/[saleId]/items">) {
  return handle(async () => {
    const { saleId } = await ctx.params;
    const input = CreateItemSchema.parse(await readJson(req));
    const { item, created } = await createItem(await getRequestContext(), saleId, input);
    return Response.json({ item, created }, { status: created ? 201 : 200 });
  });
}

/** Lightweight status list for polling (rapid capture queue). */
export async function GET(req: Request, ctx: RouteContext<"/api/sales/[saleId]/items">) {
  return handle(async () => {
    const { saleId } = await ctx.params;
    const sale = await loadSale(await getRequestContext(), saleId);
    const ids = new URL(req.url).searchParams.get("ids")?.split(",").filter(Boolean);
    const repo = await getRepo();
    const items = (await repo.listItems(sale.id)).filter((i) => !ids || ids.includes(i.id));
    return {
      items: items.map((i) => ({
        id: i.id,
        item_number: i.item_number,
        status: i.status,
        title: i.title,
        quick_label: i.quick_label,
        suggested_tag_price: i.suggested_tag_price,
        evidence_quality: i.evidence_quality,
        ai_error: i.ai_error,
        primary_photo_id: i.primary_photo_id,
      })),
    };
  });
}
