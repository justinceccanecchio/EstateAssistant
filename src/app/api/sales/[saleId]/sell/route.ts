import { route } from "@/lib/http";
import { findItems, liveSummary } from "@/lib/services/selling";

/** ?q= searches items; without q returns the live sale-day summary. */
export const GET = route<{ saleId: string }>({ perm: "sell" }, async ({ ctx, req, params }) => {
  const q = new URL(req.url).searchParams.get("q");
  if (q != null) return { items: await findItems(ctx, params.saleId, q.slice(0, 100)) };
  return { summary: await liveSummary(ctx, params.saleId) };
});
