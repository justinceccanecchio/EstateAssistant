import { z } from "zod";
import { getRepo } from "@/lib/db";
import { route, readJson } from "@/lib/http";

const Body = z.object({ simulate_ai_failures: z.number().int().min(0).max(20) });

export const POST = route({ perm: "company_settings", write: true }, async ({ ctx, req }) => {
  const body = Body.parse(await readJson(req));
  const repo = await getRepo();
  return { workspace: await repo.updateWorkspaceSettings(ctx.workspaceId, body) };
});
