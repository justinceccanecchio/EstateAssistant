import { startSession } from "@/lib/auth/session";
import { ensureDemoCompany } from "@/lib/db/seed";
import { handle, readJson } from "@/lib/http";
import { DemoSchema } from "@/lib/schemas-auth";
import { demoUser } from "@/lib/services/accounts";

/** Local demo mode only (demoUser refuses otherwise). */
export const POST = (req: Request) =>
  handle(async () => {
    const { role } = DemoSchema.parse(await readJson(req).catch(() => ({})));
    await ensureDemoCompany();
    const { user, orgId } = await demoUser(role);
    await startSession(user.id, orgId);
    return { ok: true, redirect: "/dashboard" };
  });
