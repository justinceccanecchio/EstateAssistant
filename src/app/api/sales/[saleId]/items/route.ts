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
    const params = new URL(req.url).searchParams;
    const ids = params.get("ids")?.split(",").filter(Boolean);
    const repo = await getRepo();
    let items = (await repo.listItems(sale.id)).filter((i) => !ids || ids.includes(i.id));
    // ?recent=1 → the latest items created in the last 12 hours (restores capture progress after a refresh).
    if (params.get("recent")) {
      const since = new Date(Date.now() - 12 * 3600_000).toISOString();
      items = items.filter((i) => i.created_at >= since).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, 12);
    }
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
