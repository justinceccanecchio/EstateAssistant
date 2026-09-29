import { assertBillingEnabled } from "@/lib/billing/entitlements";
import { getCompany } from "@/lib/auth/context";
import { portalUrl } from "@/lib/billing/stripe";
import { route } from "@/lib/http";

export const POST = route({ perm: "billing" }, async ({ ctx, req }) => {
  assertBillingEnabled();
  return { url: await portalUrl(await getCompany(ctx.workspaceId), new URL(req.url).origin) };
});
