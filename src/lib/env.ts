import "server-only";

/**
 * Environment access and integration status. Never return secret values
 * from here — only whether they are configured.
 */
export const env = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "",
  supabaseServiceKey: process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "",
  anthropicKey: process.env.ANTHROPIC_API_KEY?.trim() || "",
  anthropicModel: process.env.ANTHROPIC_MODEL?.trim() || "claude-opus-5",
  anthropicEffort: (process.env.ANTHROPIC_EFFORT?.trim() || "medium") as "low" | "medium" | "high",
  aiProvider: process.env.AI_PROVIDER?.trim().toLowerCase() || "",
  ebayClientId: process.env.EBAY_CLIENT_ID?.trim() || "",
  ebayClientSecret: process.env.EBAY_CLIENT_SECRET?.trim() || "",
  ebayMarketplace: process.env.EBAY_MARKETPLACE_ID?.trim() || "EBAY_US",
  ebayEnvironment: (process.env.EBAY_ENVIRONMENT?.trim() || "production") as "production" | "sandbox",
  searchProvider: process.env.SEARCH_PROVIDER?.trim().toLowerCase() || "",
  searchApiKey: process.env.SEARCH_API_KEY?.trim() || "",
  appUrl: (process.env.APP_URL?.trim() || "http://localhost:3000").replace(/\/$/, ""),
  dataDir: process.env.DATA_DIR?.trim() || (process.env.VERCEL ? "/tmp/estate-assistant-data" : ".data"),
  demoSeed: process.env.DEMO_SEED?.trim() !== "false",
  /** How long an analysis may run before the UI offers Retry (default 3 minutes; lowered in tests). */
  analysisStaleMs: Math.max(2000, Number(process.env.ANALYSIS_STALE_MS) || 3 * 60 * 1000),
};

export const isSupabaseConfigured = () => Boolean(env.supabaseUrl && env.supabaseServiceKey);

/** Which AI provider handles analysis. "mock" is deterministic and offline. */
export function activeAiProvider(): "anthropic" | "mock" {
  if (env.aiProvider === "mock") return "mock";
  if (env.aiProvider === "anthropic") return "anthropic";
  return env.anthropicKey ? "anthropic" : "mock";
}
