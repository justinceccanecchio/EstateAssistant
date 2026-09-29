import { z } from "zod";
import { getCompany } from "@/lib/auth/context";
import { getRepo } from "@/lib/db";
import { ServiceError } from "@/lib/errors";
import { route, readJson } from "@/lib/http";

const Schema = z.object({ allowed: z.boolean() });

export const POST = route({ perm: "billing", write: true }, async ({ ctx, req }) => {
  const { allowed } = Schema.parse(await readJson(req));
  const company = await getCompany(ctx.workspaceId);
  if (allowed && company.plan === "trial") throw new ServiceError("Overage is available on paid plans. Choose a plan first.");
  const repo = await getRepo();
  await repo.updateWorkspace(company.id, { overage_allowed: allowed });
  await repo.logActivity({ workspace_id: company.id, sale_id: null, item_id: null, type: "overage_changed", message: allowed ? "Overage allowed" : "Overage turned off", metadata: { by: ctx.userId } });
  return { ok: true };
});
