import type { PlanId } from "@/lib/types";

/**
 * Subscription plans. PLACEHOLDER prices and allowances — change them here.
 * AI analysis of one item costs roughly $0.05–$0.15 with the default model,
 * so allowances are sized to keep each plan's AI cost below its price.
 */
export interface Plan {
  id: PlanId;
  name: string;
  /** USD per month; null = custom (contact sales). */
  priceMonthly: number | null;
  seats: number;
  /** AI-analyzed items included per billing period. */
  itemsPerPeriod: number;
  /** Analyses processed at the same time for this company. */
  concurrency: number;
  blurb: string;
  features: string[];
  /** Env var holding the Stripe Price id for checkout. */
  stripePriceEnv?: string;
}

/** One-time free allowance for every new company: distinct items successfully analyzed, never resets. */
export const FREE_ITEMS = 25;
export const FREE_OFFER = "Your first 25 items are free. Choose a plan to continue after that. No credit card required to get started.";
export const FREE_CTA = "Try 25 items free";
export const FREE_LIMIT_MESSAGE = "You’ve used your 25 free items. Choose a plan to continue.";
/** How an item is counted, shown wherever usage appears. */
export const ITEM_COUNT_NOTE = "An item counts once the AI has successfully read its photos. Several photos of one item are one item, and failed analyses don't count.";

export const PLANS: Record<PlanId, Plan> = {
  trial: {
    // Internal id kept as "trial" so existing companies and data keep working; shown as "Free start".
    id: "trial",
    name: "Free start",
    priceMonthly: 0,
    seats: 3,
    itemsPerPeriod: FREE_ITEMS,
    // One analysis at a time, so the 25-item limit is exact even under simultaneous requests.
    concurrency: 1,
    blurb: "Your first 25 items are free",
    features: ["Everything in Professional", "25 AI-analyzed items, one time", "No credit card required"],
  },
  professional: {
    id: "professional",
    name: "Professional",
    priceMonthly: 75,
    seats: 3,
    itemsPerPeriod: 750,
    concurrency: 2,
    blurb: "For companies running a sale or two a month",
    features: ["3 team members", "750 AI-analyzed items / month", "Unlimited sales & manual pricing", "Client estimate reports", "Sale-day selling & settlement"],
    stripePriceEnv: "STRIPE_PRICE_PROFESSIONAL",
  },
  business: {
    id: "business",
    name: "Business",
    priceMonthly: 150,
    seats: 10,
    itemsPerPeriod: 2000,
    concurrency: 4,
    blurb: "For busy companies with crews in several houses",
    features: ["10 team members", "2,000 AI-analyzed items / month", "Faster processing (4 at a time)", "Everything in Professional"],
    stripePriceEnv: "STRIPE_PRICE_BUSINESS",
  },
  enterprise: {
    id: "enterprise",
    name: "Enterprise",
    priceMonthly: null,
    seats: 50,
    itemsPerPeriod: 20000,
    concurrency: 8,
    blurb: "More than 2,000 items a month, or several locations",
    features: ["Priced separately for your volume", "Custom seats", "Priority support", "Onboarding help"],
  },
};

/**
 * Extra analyzed items beyond the Professional allowance, when an owner turns
 * it on — only up to SEPARATE_PRICING_ABOVE items a month in total.
 */
export const OVERAGE = { perItems: 100, priceUsd: 12, stripePriceEnv: "STRIPE_PRICE_OVERAGE" } as const;

/** Anything over this many analyzed items per month is priced separately (custom quote), never charged automatically. */
export const SEPARATE_PRICING_ABOVE = 2000;

export const PUBLIC_PLANS: PlanId[] = ["professional", "business", "enterprise"];
