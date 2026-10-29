import { z } from "zod";
import { getCompany } from "@/lib/auth/context";
import { assertBillingEnabled } from "@/lib/billing/entitlements";
import { confirmSwitch, keepUnlimited, previewSwitch } from "@/lib/billing/switch";
import { route, readJson } from "@/lib/http";

const Schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("preview"), to: z.enum(["per_item", "unlimited"]) }),
  z.object({ action: z.literal("confirm"), to: z.enum(["per_item", "unlimited"]), expectedChargeCents: z.number().int().min(0) }),
  z.object({ action: z.literal("keep_unlimited") }),
]);

/** In-app plan switching (owners only). Preview first; confirm with the charge the owner saw. */
export const POST = route({ perm: "billing" }, async ({ ctx, req }) => {
  assertBillingEnabled();
  const input = Schema.parse(await readJson(req));
  const company = await getCompany(ctx.workspaceId);
  if (input.action === "preview") return previewSwitch(company, input.to);
  if (input.action === "confirm") return confirmSwitch(company, input.to, input.expectedChargeCents);
  return keepUnlimited(company);
});
