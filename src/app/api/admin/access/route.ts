import { z } from "zod";
import { grantPlatformAdmin, revokePlatformAdmin } from "@/lib/admin/access";
import { adminRoute, readJson } from "@/lib/http";

const Body = z.object({ email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(200) });

/** Grant platform-admin access (active only once that email is verified). Audited. */
export const POST = adminRoute(async ({ ctx, req }) => {
  const { email } = Body.parse(await readJson(req));
  return grantPlatformAdmin(email, { userId: ctx.userId, email: ctx.email ?? "" }, new URL(req.url).origin);
});

/** Revoke access. Takes effect on the admin's next request, including open sessions. Audited. */
export const DELETE = adminRoute(async ({ ctx, req }) => {
  const { email } = Body.parse(await readJson(req));
  return revokePlatformAdmin(email, { userId: ctx.userId, email: ctx.email ?? "" });
});
