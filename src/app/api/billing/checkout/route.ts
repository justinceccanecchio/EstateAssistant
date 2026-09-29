import { assertBillingEnabled } from "@/lib/billing/entitlements";
import { z } from "zod";
import { getCompany } from "@/lib/auth/context";
import { startCheckout } from "@/lib/billing/stripe";
import { route, readJson } from "@/lib/http";

const Schema = z.object({ plan: z.enum(["professional", "business"]) });

// Not `write`: a company whose trial ended must still be able to subscribe.
export const POST = route({ perm: "billing" }, async ({ ctx, req }) => {
  assertBillingEnabled();
  const { plan } = Schema.parse(await readJson(req));
  return startCheckout(ctx, await getCompany(ctx.workspaceId), plan, new URL(req.url).origin);
});
