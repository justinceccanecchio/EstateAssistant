import { assertBillingEnabled } from "@/lib/billing/entitlements";
import { z } from "zod";
import { getCompany } from "@/lib/auth/context";
import { simulate } from "@/lib/billing/stripe";
import { route, readJson } from "@/lib/http";

const Schema = z.object({ plan: z.enum(["professional", "business", "enterprise"]).optional(), status: z.enum(["active", "past_due", "canceled", "trialing"]) });

/** Local demo mode only (simulate() refuses otherwise). */
export const POST = route({ perm: "billing" }, async ({ ctx, req }) => {
  assertBillingEnabled();
  const input = Schema.parse(await readJson(req));
  await simulate(await getCompany(ctx.workspaceId), input);
  return { ok: true };
});
