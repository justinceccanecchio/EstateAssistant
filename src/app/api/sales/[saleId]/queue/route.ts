import { after } from "next/server";
import { z } from "zod";
import { getRepo } from "@/lib/db";
import { route, readJson } from "@/lib/http";
import { loadSale } from "@/lib/services/items";
import { drainQueue } from "@/lib/services/queue";

const Schema = z.object({ action: z.enum(["pause", "resume", "cancel"]) });

export const POST = route<{ saleId: string }>({ perm: "manage_sales", write: true }, async ({ ctx, req, params }) => {
  const { action } = Schema.parse(await readJson(req));
  const sale = await loadSale(ctx, params.saleId);
  const repo = await getRepo();
  if (action === "pause" || action === "resume") {
    await repo.updateSale(sale.id, { analysis_paused: action === "pause" });
    if (action === "resume") after(() => drainQueue({ deadlineMs: 240_000 }).then(() => undefined));
    await repo.logActivity({ workspace_id: sale.workspace_id, sale_id: sale.id, item_id: null, type: `queue_${action}d`, message: `Analysis ${action}d`, metadata: { by: ctx.userId } });
    return { message: action === "pause" ? "Paused — items already being analyzed will finish." : "Resumed" };
  }
  // Cancel only jobs that haven't started; running ones finish normally.
  const waiting = await repo.selectRows("analysis_jobs", { match: { sale_id: sale.id, status: "queued" } });
  for (const j of waiting) {
    await repo.updateRow("analysis_jobs", j.id, { status: "canceled", last_error: "Canceled by operator" });
    const item = await repo.getItem(j.item_id);
    if (item && item.current_analysis_run_id === j.run_id && item.status === "analyzing") {
      await repo.updateItemIfRun(item.id, j.run_id!, { status: item.ai_draft ? "needs_review" : "draft", ai_status: item.ai_draft ? "succeeded" : "idle", ai_stage: null, current_analysis_run_id: null });
    }
    if (j.run_id) await repo.updateAnalysisRun(j.run_id, { status: "failed", error: "Canceled", error_code: "canceled", completed_at: new Date().toISOString() }).catch(() => undefined);
  }
  await repo.logActivity({ workspace_id: sale.workspace_id, sale_id: sale.id, item_id: null, type: "queue_canceled", message: `Canceled ${waiting.length} waiting analyses`, metadata: { by: ctx.userId } });
  return { message: `Canceled ${waiting.length} waiting analyses` };
});
