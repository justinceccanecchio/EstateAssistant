import { getRequestContext } from "@/lib/auth/context";
import { getRepo } from "@/lib/db";
import { ServiceError } from "@/lib/errors";
import { handle } from "@/lib/http";
import { checkRateLimit, sendVerificationEmail } from "@/lib/services/accounts";

/** Email the signed-in user a link that confirms they own their address. */
export const POST = (req: Request) =>
  handle(async () => {
    const ctx = await getRequestContext();
    checkRateLimit(`verify:${ctx.userId}`, 5, 60 * 60_000);
    const user = await (await getRepo()).getRow("users", ctx.userId!);
    if (!user) throw new ServiceError("Account not found.", 404);
    if (user.email_verified_at) return { ok: true, alreadyVerified: true };
    const { delivered } = await sendVerificationEmail(user, new URL(req.url).origin, "admin");
    return { ok: true, delivered };
  });
