import { getRepo } from "@/lib/db";
import { route, readJson } from "@/lib/http";
import { CreateItemSchema } from "@/lib/schemas";
import { createItem, loadSale } from "@/lib/services/items";

type P = { saleId: string };

/** Create an item. Idempotent on client_request_id, so retries never duplicate. */
export const POST = route<P>({ perm: "capture", write: true }, async ({ ctx, req, params }) => {
  const input = CreateItemSchema.parse(await readJson(req));
  const { item, created } = await createItem(ctx, params.saleId, input);
  return Response.json({ item, created }, { status: created ? 201 : 200 });
});

/** Lightweight status list for polling (capture queue). */
export const GET = route<P>({ perm: "view" }, async ({ ctx, req, params }) => {
  const sale = await loadSale(ctx, params.saleId);
  const query = new URL(req.url).searchParams;
  const ids = query.get("ids")?.split(",").filter(Boolean);
  const repo = await getRepo();
  let items = (await repo.listItems(sale.id)).filter((i) => !ids || ids.includes(i.id));
  // ?recent=1 → the latest items created in the last 12 hours (restores capture progress after a refresh).
  if (query.get("recent")) {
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
