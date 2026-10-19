import "server-only";
import { comparableProviders } from "./comps";
import { activeAiProvider, env, isSupabaseConfigured } from "./env";

export interface IntegrationStatus {
  id: string;
  name: string;
  state: "connected" | "configured" | "missing" | "demo" | "manual";
  stateLabel: string;
  enables: string;
  details: string[];
  checkable: boolean;
}

/** Status for the Settings page. Never includes secret values. */
export function integrationStatuses(): IntegrationStatus[] {
  const ai = activeAiProvider();
  const ebay = comparableProviders.find((p) => p.id === "ebay")!.status();
  const web = comparableProviders.find((p) => p.id === "web_search")!.status();
  const fb = comparableProviders.find((p) => p.id === "facebook_marketplace")!.status();
  return [
    {
      id: "anthropic",
      name: "Anthropic (Claude vision)",
      state: env.anthropicKey ? (ai === "anthropic" ? "configured" : "demo") : "missing",
      stateLabel: env.anthropicKey ? (ai === "anthropic" ? "Configured" : `Key present — not in use (AI_PROVIDER=${env.aiProvider})`) : "Missing API key",
      enables: "Reads item photos and drafts titles, descriptions, identifiers and search terms; weighs comparables for price suggestions.",
      details: env.anthropicKey
        ? [`Model: ${env.anthropicModel}`, `Effort: ${env.anthropicEffort}`]
        : ["Without a key, photos can be uploaded and organized, but Analyze explains that AI isn't set up. Prices can still be calculated from comparables you add."],
      checkable: Boolean(env.anthropicKey),
    },
    {
      id: "qwen",
      name: "Qwen (Alibaba Cloud vision)",
      state: env.qwenKey ? (ai === "qwen" ? "configured" : "demo") : "missing",
      stateLabel: env.qwenKey ? (ai === "qwen" ? "Configured — in use" : "Key present — not in use (set AI_PROVIDER=qwen)") : "Not connected",
      enables: "Alternative to Anthropic: reads item photos and drafts the same fields, and weighs comparables for price suggestions.",
      details: env.qwenKey
        ? [`Model: ${env.qwenModel}`, `Endpoint: ${new URL(env.qwenBaseUrl).host}`, env.qwenPrices ? `Cost tracking: $${env.qwenPrices.input} / $${env.qwenPrices.output} per million tokens` : "Cost per analysis isn't tracked (set QWEN_PRICE_INPUT and QWEN_PRICE_OUTPUT)."]
        : ["Optional. Set QWEN_API_KEY and AI_PROVIDER=qwen to use Qwen instead of Anthropic."],
      checkable: Boolean(env.qwenKey),
    },
    {
      id: "supabase",
      name: "Supabase (database & photo storage)",
      state: isSupabaseConfigured() ? "configured" : "demo",
      stateLabel: isSupabaseConfigured() ? "Configured" : "Local storage",
      enables: "Durable storage for sales, items, photos and history, ready for multiple devices and future sign-in.",
      details: isSupabaseConfigured()
        ? ["Service-role key is used only on the server.", "Photos stored in the private 'item-photos' bucket."]
        : [`Data is saved in a local file (${env.dataDir}) on this computer. Fine for demos; not shared between devices.`],
      checkable: isSupabaseConfigured(),
    },
    {
      id: "ebay",
      name: "eBay",
      state: ebay.configured ? "configured" : "missing",
      stateLabel: ebay.configured ? "Configured" : "Not connected",
      enables: `Data available: ${ebay.dataAvailable.join(", ")}.`,
      details: ebay.limitations,
      checkable: ebay.configured,
    },
    {
      id: "search",
      name: web.name,
      state: web.configured ? "configured" : "missing",
      stateLabel: web.configured ? "Configured" : "Not connected",
      enables: `Optional. ${web.dataAvailable.join(", ")}.`,
      details: [...web.limitations, "Supported: SEARCH_PROVIDER=tavily or serper."],
      checkable: false,
    },
    {
      id: "facebook",
      name: fb.name,
      state: "manual",
      stateLabel: "Manual comparable source",
      enables: "Paste a Marketplace listing URL and price with Add Comparable.",
      details: fb.limitations,
      checkable: false,
    },
  ];
}
