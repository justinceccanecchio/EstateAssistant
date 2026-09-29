import { endSession } from "@/lib/auth/session";
import { handle } from "@/lib/http";

export const POST = () =>
  handle(async () => {
    await endSession();
    return { ok: true, redirect: "/signin" };
  });
