import { after } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/context";
import { route, readJson } from "@/lib/http";
import { runBulkAction } from "@/lib/services/bulk";
import { drainQueue } from "@/lib/services/queue";

const Filter = z.object({
  show: z.enum(["all", "review", "analyzing", "approved", "unassigned", "mine"]),
  q: z.string().max(100),
  sort: z.enum(["recent", "price_desc", "price_asc", "status", "number"]),
  category: z.string().max(100),
  room: z.string().max(100),
  attention: z.boolean(),
  page: z.number().int().min(1),
});

const Schema = z
  .object({
    ids: z.array(z.string().max(100)).max(5000).optional(),
    filter: Filter.optional(),
  })
  .and(
    z.discriminatedUnion("action", [
      z.object({ action: z.literal("set_category"), value: z.string().trim().min(1, "Enter a category.").max(100) }),
      z.object({ action: z.literal("set_room"), value: z.string().trim().min(1, "Enter a room.").max(100) }),
      z.object({ action: z.literal("assign"), value: z.string().max(100).nullable() }),
      z.object({ action: z.literal("pricing_rule"), rule: z.object({ kind: z.enum(["accept_suggested", "adjust_pct", "round"]), pct: z.number().optional() }) }),
      z.object({ action: z.literal("approve") }),
      z.object({ action: z.literal("analyze") }),
    ]),
  );

export const POST = route<{ saleId: string }>({ perm: "manage_sales", write: true }, async ({ ctx, req, params }) => {
  const input = Schema.parse(await readJson(req));
  if (input.action === "approve") requirePermission(ctx, "approve");
  if (input.action === "pricing_rule") requirePermission(ctx, "price");
  const result = await runBulkAction(ctx, params.saleId, { ids: input.ids, filter: input.filter }, input);
  if (result.queuedJobs) after(() => drainQueue({ deadlineMs: 240_000 }).then(() => undefined));
  return result;
});
