import { startSession } from "@/lib/auth/session";
import { handle, readJson } from "@/lib/http";
import { safeNext, SignInSchema } from "@/lib/schemas-auth";
import { checkRateLimit, signInWithPassword } from "@/lib/services/accounts";

export const POST = (req: Request) =>
  handle(async () => {
    const input = SignInSchema.parse(await readJson(req));
    checkRateLimit(`signin:${input.email}:${req.headers.get("x-forwarded-for") ?? "local"}`);
    const { user, orgId } = await signInWithPassword(input.email, input.password);
    await startSession(user.id, orgId);
    return { ok: true, redirect: safeNext(input.next) };
  });
