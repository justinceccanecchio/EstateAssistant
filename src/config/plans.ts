import type { PlanId } from "@/lib/types";

/**
 * EstateAssistant pricing. Change prices and wording here.
 *
 * - Every real business gets its first FREE_ITEMS successfully analyzed items
 *   free, once, shared across all its users and projects.
 * - After that, the business chooses either pay-per-item or unlimited.
 *
 * An "item" is one inventory record whose photos the AI has successfully
 * analyzed, however many photos it has. Its first successful analysis counts
 * once; re-analyzing it, failed analyses and automatic retries never count;
 * deleting it doesn't give the item back.
 */
export const FREE_ITEMS = 100;
export const PER_ITEM_PRICE_USD = 0.1;
export const UNLIMITED_MONTHLY_USD = 99;

/** The two choices offered once the free items are used. */
export type PricingChoiceId = "per_item" | "unlimited";

export interface PricingChoice {
  id: PricingChoiceId;
  name: string;
  price: string;
  blurb: string;
  points: string[];
  /** Env var holding the Stripe Price id (next stage). */
  stripePriceEnv: string;
}

export const PRICING_CHOICES: PricingChoice[] = [
  {
    id: "per_item",
    name: "Pay per item",
    price: `$${PER_ITEM_PRICE_USD.toFixed(2)} per item`,
    blurb: "For occasional sales. Pay only for the items you analyze.",
    points: ["$0.10 for each new item analyzed", "Re-analyzing an item is free", "No monthly fee"],
    stripePriceEnv: "STRIPE_PRICE_PER_ITEM",
  },
  {
    id: "unlimited",
    name: "Unlimited",
    price: `$${UNLIMITED_MONTHLY_USD}/month`,
    blurb: "For busy companies. Analyze as many items as you need.",
    points: ["Unlimited analyzed items", "All your team members", "Cancel any time"],
    stripePriceEnv: "STRIPE_PRICE_UNLIMITED",
  },
];

export const FREE_OFFER = `Your first ${FREE_ITEMS} analyzed items are free. No credit card required.`;
/** How an item is counted, shown wherever usage appears. */
export const ITEM_COUNT_NOTE =
  "An item counts once, the first time the AI successfully reads its photos — however many photos it has. Re-analyzing it, failed analyses and automatic retries don't count, and deleting an item doesn't give it back.";
export const BILLING_SETUP_COMING =
  "Billing setup is coming soon. You can't choose a plan yet, and nothing will be charged. Your items, photos, prices and reports stay available, and you can keep pricing items by hand.";

/** Shown when a business has used its free items and has no paid choice active. */
export function freeItemsUsedMessage(isOwner: boolean) {
  return isOwner
    ? `You've used your ${FREE_ITEMS} free items. To analyze more, choose pay-per-item ($${PER_ITEM_PRICE_USD.toFixed(2)} each) or unlimited ($${UNLIMITED_MONTHLY_USD}/month) in Plan & usage. Your existing work stays available.`
    : `Your company has used its ${FREE_ITEMS} free items. Ask your company owner to choose pay-per-item or unlimited to analyze more. Your existing work stays available.`;
}

/** Display names for every plan id a company record can hold. */
export const PLAN_NAMES: Record<PlanId, string> = {
  trial: "Free",
  per_item: "Pay per item",
  unlimited: "Unlimited",
  // Earlier plans, kept so any existing records still display correctly.
  professional: "Professional (earlier plan)",
  business: "Business (earlier plan)",
  enterprise: "Enterprise (earlier plan)",
};

/** Analyses processed at the same time for one company. Allowance limits don't depend on this. */
export const ANALYSIS_CONCURRENCY = 4;
