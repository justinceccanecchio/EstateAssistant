import { checkStripeSetup } from "@/lib/billing/stripe";
import { env } from "@/lib/env";
import { adminRoute } from "@/lib/http";

/** Platform admins: read-only check of this server's Stripe setup (no secrets returned, nothing created). */
export const POST = adminRoute(async () => checkStripeSetup(`${env.appUrl}/api/billing/webhook`));
