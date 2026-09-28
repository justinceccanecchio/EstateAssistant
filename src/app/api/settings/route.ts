import { z } from "zod";
import { getRequestContext } from "@/lib/auth/context";
import { getRepo } from "@/lib/db";
import { handle, readJson } from "@/lib/http";

const Body = z.object({ simulate_ai_failures: z.number().int().min(0).max(20) });

export async function POST(req: Request) {
  return handle(async () => {
    const ctx = await getRequestContext();
    const body = Body.parse(await readJson(req));
    const repo = await getRepo();
    return { workspace: await repo.updateWorkspaceSettings(ctx.workspaceId, body) };
  });
}
