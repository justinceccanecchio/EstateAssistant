import { handleWebhook } from "@/lib/billing/stripe";
import { handle } from "@/lib/http";

/** Stripe webhook. The raw body is verified against STRIPE_WEBHOOK_SECRET before anything is trusted. */
export const POST = (req: Request) => handle(async () => handleWebhook(await req.text(), req.headers.get("stripe-signature")));
