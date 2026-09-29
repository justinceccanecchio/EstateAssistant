import { exitDemo } from "@/lib/auth/session";
import { handle } from "@/lib/http";
import { isDemoCompanyId } from "@/lib/services/accounts";

/** Leave the demo company: back to your own company if you were signed in, otherwise signed out. */
export const POST = () =>
  handle(async () => {
    const restored = await exitDemo(isDemoCompanyId);
    return { ok: true, restored, redirect: restored ? "/dashboard" : "/" };
  });
