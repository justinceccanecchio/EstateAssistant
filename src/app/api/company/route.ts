import { z } from "zod";
import { getCompany } from "@/lib/auth/context";
import { getRepo } from "@/lib/db";
import { resolveAssumptions } from "@/lib/estimates";
import { route, readJson } from "@/lib/http";
import { AssumptionsSchema, FeeSchema } from "@/lib/schemas";

const Schema = z.object({
  name: z.string().trim().min(2, "Enter the company name").max(120).optional(),
  commission_pct: z.number().min(0).max(100).optional(),
  default_fees: z.array(FeeSchema).max(20).optional(),
  assumptions: AssumptionsSchema.optional(),
  report_intro: z.string().max(3000).optional(),
  report_methodology: z.string().max(3000).optional(),
});

/** Company profile and estimate defaults (admins and owners). */
export const PATCH = route({ perm: "company_settings", write: true }, async ({ ctx, req }) => {
  const { name, assumptions, ...settings } = Schema.parse(await readJson(req));
  const repo = await getRepo();
  const company = await getCompany(ctx.workspaceId);
  if (name && name !== company.name) await repo.updateWorkspace(company.id, { name });
  const merged = assumptions ? resolveAssumptions(company.settings.assumptions, assumptions) : undefined;
  await repo.updateWorkspaceSettings(company.id, { ...settings, ...(merged ? { assumptions: merged } : {}) });
  await repo.logActivity({ workspace_id: company.id, sale_id: null, item_id: null, type: "company_settings", message: "Company settings updated", metadata: { by: ctx.userId } });
  return { ok: true };
});
