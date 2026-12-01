import { cookies } from "next/headers";
import { GOOGLE_PENDING_COOKIE } from "@/lib/auth/constants";
import { handle, readJson } from "@/lib/http";
import { GoogleLinkSchema } from "@/lib/schemas-auth";
import { checkRateLimit } from "@/lib/services/accounts";
import { linkWithPassword } from "@/lib/services/google-accounts";
import { applyOutcome } from "../responses";

export const POST = (req: Request) =>
  handle(async () => {
    const { password } = GoogleLinkSchema.parse(await readJson(req));
    checkRateLimit(`google-link:${req.headers.get("x-forwarded-for") ?? "local"}`);
    const token = (await cookies()).get(GOOGLE_PENDING_COOKIE)?.value;
    return { ok: true, redirect: await applyOutcome(await linkWithPassword(token, password, new URL(req.url).origin)) };
  });
