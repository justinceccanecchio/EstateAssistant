import { cookies } from "next/headers";
import { GOOGLE_PENDING_COOKIE } from "@/lib/auth/constants";
import { cookieOpts } from "@/lib/auth/session";
import { handle } from "@/lib/http";
import { sendLinkProof } from "@/lib/services/google-accounts";

export const POST = (req: Request) =>
  handle(async () => {
    const jar = await cookies();
    const token = jar.get(GOOGLE_PENDING_COOKIE)?.value;
    const { expiresAt } = await sendLinkProof(token, new URL(req.url).origin);
    // The emailed link restarts the clock, so this browser's cookie has to last exactly as long.
    jar.set(GOOGLE_PENDING_COOKIE, token!, cookieOpts(new Date(expiresAt)));
    return { ok: true };
  });
