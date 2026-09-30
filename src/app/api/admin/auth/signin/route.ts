import { startSession } from "@/lib/auth/session";
import { handle, readJson } from "@/lib/http";
import { safeNext, SignInSchema } from "@/lib/schemas-auth";
import { adminSignIn, checkRateLimit } from "@/lib/services/accounts";

export const POST = (req: Request) =>
  handle(async () => {
    const input = SignInSchema.parse(await readJson(req));
    checkRateLimit(`admin-signin:${input.email}:${req.headers.get("x-forwarded-for") ?? "local"}`);
    const { user, orgId } = await adminSignIn(input.email, input.password, new URL(req.url).origin);
    await startSession(user.id, orgId);
    const next = safeNext(input.next, "/admin");
    return { ok: true, redirect: next.startsWith("/admin") ? next : "/admin" };
  });
