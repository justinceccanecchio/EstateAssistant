import { getSessionContext } from "@/lib/auth/context";
import { handle, readJson } from "@/lib/http";
import { LinkProofSchema, VerifyConsumeSchema } from "@/lib/schemas-auth";
import { consumeEmailVerification } from "@/lib/services/accounts";

// POST (from a button on /verify-email) so email link scanners can't use up the token.
export const POST = (req: Request) =>
  handle(async () => {
    const { token, admin, ...proof } = VerifyConsumeSchema.extend(LinkProofSchema.shape).parse(await readJson(req));
    await consumeEmailVerification(token, proof);
    // Confirming proves the inbox; signing in (password) is still a separate step.
    if (admin) return { ok: true, redirect: "/admin/signin?verified=1" };
    // Choosing a new password ends every session, and this browser may not have had one.
    const destination = "/dashboard?verified=1";
    return { ok: true, redirect: (await getSessionContext()) ? destination : `/signin?next=${encodeURIComponent(destination)}` };
  });
