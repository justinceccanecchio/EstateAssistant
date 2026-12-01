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
  /** Qwen on Alibaba Cloud Model Studio (DashScope). */
  qwenKey: (process.env.QWEN_API_KEY ?? process.env.DASHSCOPE_API_KEY)?.trim() || "",
  qwenModel: process.env.QWEN_MODEL?.trim() || "qwen3-vl-plus",
  qwenBaseUrl: (process.env.QWEN_BASE_URL?.trim() || "https://dashscope-intl.aliyuncs.com/compatible-mode/v1").replace(/\/$/, ""),
  qwenPrices:
    Number(process.env.QWEN_PRICE_INPUT) > 0 && Number(process.env.QWEN_PRICE_OUTPUT) > 0
      ? { input: Number(process.env.QWEN_PRICE_INPUT), output: Number(process.env.QWEN_PRICE_OUTPUT) }
      : null,
  ebayClientId: process.env.EBAY_CLIENT_ID?.trim() || "",
  ebayClientSecret: process.env.EBAY_CLIENT_SECRET?.trim() || "",
  ebayMarketplace: process.env.EBAY_MARKETPLACE_ID?.trim() || "EBAY_US",
  ebayEnvironment: (process.env.EBAY_ENVIRONMENT?.trim() || "production") as "production" | "sandbox",
  searchProvider: process.env.SEARCH_PROVIDER?.trim().toLowerCase() || "",
  searchApiKey: process.env.SEARCH_API_KEY?.trim() || "",
  appUrl: (process.env.APP_URL?.trim() || "http://localhost:3000").replace(/\/$/, ""),
  dataDir: process.env.DATA_DIR?.trim() || (process.env.VERCEL ? "/tmp/estate-assistant-data" : ".data"),
  /** Seed the sample company into an empty local data file (development and tests only). */
  demoSeed: process.env.DEMO_SEED?.trim() === "true",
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
  /** "Continue with Google" (OpenID Connect web client). The button is hidden until both are set. */
  googleClientId: process.env.GOOGLE_CLIENT_ID?.trim() || "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim() || "",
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
export const isDemoCompanyAvailable = () => isDemoMode() && process.env.ENABLE_DEMO_COMPANY?.trim() === "true";

/**
 * Plans, free allowances and checkout. Off for this release: every business
 * can use the whole workflow without choosing a plan or paying. Billing code
 * and existing subscription records are kept; set BILLING_ENABLED=true to
 * bring plans back. (Read at call time so tests can switch it.)
 */
export const billingEnabled = () => process.env.BILLING_ENABLED?.trim() === "true";

/** Abuse safeguard while billing is off: analyses per business per 24 hours. */
export const analysisDailyLimit = () => Math.max(1, Number(process.env.ANALYSIS_DAILY_LIMIT) || 3000);
export const isStripeConfigured = () => Boolean(env.stripeSecretKey);
export const isGoogleConfigured = () => Boolean(env.googleClientId && env.googleClientSecret);
export const isEmailConfigured = () => Boolean(env.resendApiKey);

export type AiProviderKind = "anthropic" | "qwen" | "mock" | "none";

/**
 * Which AI provider handles analysis. AI_PROVIDER picks one explicitly
 * ("anthropic", "qwen" or "mock"); otherwise Anthropic is used when its key is
 * set, then Qwen. The offline "mock" analyzer only runs when explicitly
 * requested (tests and development) — it never stands in silently for real
 * analysis. Without a key for the chosen service the answer is "none" and
 * analysis explains how to set it up.
 */
export function activeAiProvider(): AiProviderKind {
  if (env.aiProvider === "mock") return "mock";
  if (env.aiProvider === "qwen") return env.qwenKey ? "qwen" : "none";
  if (env.aiProvider === "anthropic") return env.anthropicKey ? "anthropic" : "none";
  if (env.anthropicKey) return "anthropic";
  return env.qwenKey ? "qwen" : "none";
}

/** A real AI service (not the offline test analyzer) reads the photos. */
export const realAiActive = () => {
  const ai = activeAiProvider();
  return ai === "anthropic" || ai === "qwen";
};

export const AI_NOT_CONFIGURED_MESSAGE =
  "AI analysis isn't set up on this server yet, so nothing was analyzed. Your photos are saved. An administrator needs to add an AI API key (ANTHROPIC_API_KEY, or QWEN_API_KEY with AI_PROVIDER=qwen); then choose Analyze again.";
