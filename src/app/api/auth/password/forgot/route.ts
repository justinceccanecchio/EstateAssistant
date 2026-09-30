import { handle, readJson } from "@/lib/http";
import { ForgotSchema } from "@/lib/schemas-auth";
import { checkRateLimit, requestPasswordReset } from "@/lib/services/accounts";

/** Always answers the same way, so it never reveals whether an account exists. */
export const POST = (req: Request) =>
  handle(async () => {
    const { email, audience } = ForgotSchema.parse(await readJson(req));
    checkRateLimit(`reset:${email}`, 5, 60 * 60_000);
    await requestPasswordReset(email, new URL(req.url).origin, audience);
    return { ok: true };
  });
