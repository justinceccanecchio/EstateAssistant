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
  /** How long a running analysis may take before it counts as stalled and its job lease expires (default 5 min; lowered in tests). */
  analysisStaleMs: Math.max(2000, Number(process.env.ANALYSIS_STALE_MS) || 5 * 60 * 1000),
  /** Parallel analysis workers per queue drain on this server. */
  queueWorkers: Math.min(16, Math.max(1, Number(process.env.QUEUE_WORKERS) || 4)),
  /** Shared secret for the scheduled queue tick (e.g. Vercel Cron). */
  cronSecret: process.env.CRON_SECRET?.trim() || "",
  /** Transactional email (magic links, invites). Without it, demo mode shows links on screen. */
  resendApiKey: process.env.RESEND_API_KEY?.trim() || "",
  emailFrom: process.env.EMAIL_FROM?.trim() || "EstateAssistant <no-reply@example.com>",
  stripeSecretKey: process.env.STRIPE_SECRET_KEY?.trim() || "",
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET?.trim() || "",
  /** Comma-separated emails that can open the internal platform admin view. */
  platformAdminEmails: (process.env.PLATFORM_ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean),
};

export const isSupabaseConfigured = () => Boolean(env.supabaseUrl && env.supabaseServiceKey);

/** Local demo mode: no database configured. Enables the demo company and on-screen email links. */
export const isDemoMode = () => !isSupabaseConfigured();
/**
 * The interactive demo company (one-click sample sign-in) is only offered
 * where the database is local to this machine — never on a shared,
 * Supabase-backed deployment, where it would be an unrestricted login.
 * Local storage is not the same as sample data: real companies can live in
 * the local file too.
 */
export const isDemoCompanyAvailable = () => isDemoMode();
export const isStripeConfigured = () => Boolean(env.stripeSecretKey);
export const isEmailConfigured = () => Boolean(env.resendApiKey);

/** Which AI provider handles analysis. "mock" is deterministic and offline. */
export function activeAiProvider(): "anthropic" | "mock" {
  if (env.aiProvider === "mock") return "mock";
  if (env.aiProvider === "anthropic") return "anthropic";
  return env.anthropicKey ? "anthropic" : "mock";
}
