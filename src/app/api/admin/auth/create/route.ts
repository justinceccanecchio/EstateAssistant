import { handle, readJson } from "@/lib/http";
import { AdminCreateSchema } from "@/lib/schemas-auth";
import { checkRateLimit, createAdminAccount } from "@/lib/services/accounts";

/** Create an account for an approved admin email (no company). Access still needs the emailed confirmation. */
export const POST = (req: Request) =>
  handle(async () => {
    const input = AdminCreateSchema.parse(await readJson(req));
    checkRateLimit(`admin-create:${req.headers.get("x-forwarded-for") ?? "local"}`, Number(process.env.SIGNUP_LIMIT_PER_HOUR) || 10, 60 * 60_000);
    return createAdminAccount(input, new URL(req.url).origin);
  });
