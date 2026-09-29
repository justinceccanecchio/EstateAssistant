import { getRequestContext } from "@/lib/auth/context";
import { endSession, startSession } from "@/lib/auth/session";
import { ServiceError } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { SwitchSchema } from "@/lib/schemas-auth";
import { companiesFor } from "@/lib/services/accounts";

export const POST = (req: Request) =>
  handle(async () => {
    const ctx = await getRequestContext();
    const { orgId } = SwitchSchema.parse(await readJson(req));
    const companies = await companiesFor(ctx.userId!);
    if (!companies.some((c) => c.id === orgId)) throw new ServiceError("You're not a member of that company.", 403);
    await endSession();
    await startSession(ctx.userId!, orgId);
    return { ok: true, redirect: "/dashboard" };
  });
