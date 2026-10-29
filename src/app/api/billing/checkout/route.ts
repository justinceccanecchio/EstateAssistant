import { assertBillingEnabled } from "@/lib/billing/entitlements";
import { z } from "zod";
import { getCompany } from "@/lib/auth/context";
import { startCheckout } from "@/lib/billing/stripe";
import { route, readJson } from "@/lib/http";

const Schema = z.object({ plan: z.enum(["per_item", "unlimited"]) });

// Not `write`: a company that has used its free items must still be able to choose a plan.
export const POST = route({ perm: "billing" }, async ({ ctx, req }) => {
  assertBillingEnabled();
  const { plan } = Schema.parse(await readJson(req));
  return startCheckout(ctx, await getCompany(ctx.workspaceId), plan, new URL(req.url).origin);
});
