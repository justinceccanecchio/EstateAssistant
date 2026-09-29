import { setAsideSessionForDemo, startSession } from "@/lib/auth/session";
import { ensureDemoCompany } from "@/lib/db/seed";
import { isDemoCompanyAvailable } from "@/lib/env";
import { ServiceError } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { DemoSchema } from "@/lib/schemas-auth";
import { demoUser, isDemoCompanyId } from "@/lib/services/accounts";

/** Enter the separate demo company (local environments only). A real session is kept aside for Exit demo. */
export const POST = (req: Request) =>
  handle(async () => {
    if (!isDemoCompanyAvailable()) throw new ServiceError("The interactive demo company isn't available on this site.", 403);
    const { role } = DemoSchema.parse(await readJson(req).catch(() => ({})));
    await ensureDemoCompany();
    const { user, orgId } = await demoUser(role);
    await setAsideSessionForDemo(isDemoCompanyId);
    await startSession(user.id, orgId, { demo: true });
    return { ok: true, redirect: "/dashboard" };
  });
