import { handle, readJson } from "@/lib/http";
import { MagicSchema } from "@/lib/schemas-auth";
import { checkRateLimit, requestMagicLink } from "@/lib/services/accounts";

export const POST = (req: Request) =>
  handle(async () => {
    const { email } = MagicSchema.parse(await readJson(req));
    checkRateLimit(`magic:${email}`, 5);
    const result = await requestMagicLink(email, new URL(req.url).origin);
    // Don't reveal whether the email has an account.
    return { ok: true, demoLink: result.demoLink ?? null };
  });
