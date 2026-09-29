import { startSession } from "@/lib/auth/session";
import { handle, readJson } from "@/lib/http";
import { safeNext, SignUpSchema } from "@/lib/schemas-auth";
import { canDeliverEmail } from "@/lib/email";
import { checkRateLimit, sendVerificationEmail, signUp } from "@/lib/services/accounts";

export const POST = (req: Request) =>
  handle(async () => {
    const input = SignUpSchema.parse(await readJson(req));
    checkRateLimit(`signup:${req.headers.get("x-forwarded-for") ?? "local"}`, 10, 60 * 60_000);
    const { user, company } = await signUp(input);
    await startSession(user.id, company.id);
    // Confirm the address when email can be delivered (a failure here never blocks sign-up).
    if (canDeliverEmail()) await sendVerificationEmail(user, new URL(req.url).origin).catch((err) => console.error("verification email failed", err));
    return { ok: true, redirect: safeNext(input.next, "/dashboard?welcome=1") };
  });
