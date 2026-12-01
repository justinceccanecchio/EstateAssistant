import { cookies } from "next/headers";
import { GOOGLE_PENDING_COOKIE } from "@/lib/auth/constants";
import { handle, readJson } from "@/lib/http";
import { GoogleCompleteSchema } from "@/lib/schemas-auth";
import { checkRateLimit } from "@/lib/services/accounts";
import { completeGoogleSetup } from "@/lib/services/google-accounts";
import { applyOutcome } from "../responses";

export const POST = (req: Request) =>
  handle(async () => {
    const input = GoogleCompleteSchema.parse(await readJson(req));
    // The same anti-abuse limit as other sign-ups.
    checkRateLimit(`signup:${req.headers.get("x-forwarded-for") ?? "local"}`, Number(process.env.SIGNUP_LIMIT_PER_HOUR) || 10, 60 * 60_000);
    const token = (await cookies()).get(GOOGLE_PENDING_COOKIE)?.value;
    return { ok: true, redirect: await applyOutcome(await completeGoogleSetup(token, input, new URL(req.url).origin)) };
  });
