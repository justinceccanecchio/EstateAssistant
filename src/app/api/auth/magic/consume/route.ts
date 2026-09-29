import { startSession } from "@/lib/auth/session";
import { handle, readJson } from "@/lib/http";
import { TokenSchema } from "@/lib/schemas-auth";
import { consumeMagicLink } from "@/lib/services/accounts";

// POST (from a button on /magic) so email link scanners can't use up the token.
export const POST = (req: Request) =>
  handle(async () => {
    const { token } = TokenSchema.parse(await readJson(req));
    const { user, orgId } = await consumeMagicLink(token);
    await startSession(user.id, orgId);
    return { ok: true, redirect: "/dashboard" };
  });
