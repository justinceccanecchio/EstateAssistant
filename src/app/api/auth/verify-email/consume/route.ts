import { handle, readJson } from "@/lib/http";
import { VerifyConsumeSchema } from "@/lib/schemas-auth";
import { consumeEmailVerification } from "@/lib/services/accounts";

// POST (from a button on /verify-email) so email link scanners can't use up the token.
export const POST = (req: Request) =>
  handle(async () => {
    const { token, admin } = VerifyConsumeSchema.parse(await readJson(req));
    await consumeEmailVerification(token);
    // Confirming proves the inbox; signing in (password) is still a separate step.
    return { ok: true, redirect: admin ? "/admin/signin?verified=1" : "/dashboard?verified=1" };
  });
