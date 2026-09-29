import { handle, readJson } from "@/lib/http";
import { TokenSchema } from "@/lib/schemas-auth";
import { consumeEmailVerification } from "@/lib/services/accounts";

// POST (from a button on /verify-email) so email link scanners can't use up the token.
export const POST = (req: Request) =>
  handle(async () => {
    const { token } = TokenSchema.parse(await readJson(req));
    await consumeEmailVerification(token);
    return { ok: true, redirect: "/dashboard?verified=1" };
  });
