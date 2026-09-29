import { z } from "zod";
import { getCompany } from "@/lib/auth/context";
import { getRepo } from "@/lib/db";
import { ServiceError } from "@/lib/errors";
import { assertBillingEnabled, overagePolicy, SEPARATE_PRICING_MESSAGE } from "@/lib/billing/entitlements";
import { route, readJson } from "@/lib/http";

const Schema = z.object({ allowed: z.boolean() });

export const POST = route({ perm: "billing", write: true }, async ({ ctx, req }) => {
  assertBillingEnabled();
  const { allowed } = Schema.parse(await readJson(req));
  const company = await getCompany(ctx.workspaceId);
  // Turning extra items ON is only offered where it has a set price (Professional, up to 2,000 a month).
  // Turning it off is always allowed. Above 2,000 a month is priced separately, never switched on here.
  if (allowed && company.plan === "trial") throw new ServiceError("Extra items are available on paid plans. Choose a plan first.");
  if (allowed && overagePolicy(company) !== "up_to_cap" && !company.overage_allowed) throw new ServiceError(SEPARATE_PRICING_MESSAGE);
  const repo = await getRepo();
  await repo.updateWorkspace(company.id, { overage_allowed: allowed });
  await repo.logActivity({ workspace_id: company.id, sale_id: null, item_id: null, type: "overage_changed", message: allowed ? "Overage allowed" : "Overage turned off", metadata: { by: ctx.userId } });
  return { ok: true };
});
