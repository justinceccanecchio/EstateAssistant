import { getSessionContext } from "@/lib/auth/context";
import { endSession, startSession } from "@/lib/auth/session";
import { ServiceError } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { AcceptInviteSchema } from "@/lib/schemas-auth";
import { acceptInvite, lookupInvite } from "@/lib/services/accounts";

export const POST = (req: Request) =>
  handle(async () => {
    const input = AcceptInviteSchema.parse(await readJson(req));
    const ctx = await getSessionContext();
    const found = await lookupInvite(input.token);
    if (!found) throw new ServiceError("This invite has expired or was already used. Ask for a new one.", 400);
    let result;
    if (ctx?.userId && ctx.email === found.invite.email) {
      result = await acceptInvite(input.token, { userId: ctx.userId });
    } else {
      if (!input.name || !input.password) throw new ServiceError("Enter your name and choose a password.");
      result = await acceptInvite(input.token, { name: input.name, password: input.password });
    }
    if (ctx) await endSession();
    await startSession(result.user.id, result.orgId);
    return { ok: true, redirect: "/dashboard?joined=1" };
  });
