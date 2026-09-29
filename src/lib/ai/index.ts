import "server-only";
import { activeAiProvider, env } from "../env";
import { AnthropicProvider } from "./anthropic";
import { MockProvider } from "./mock";
import { AiError, type AiProvider } from "./provider";

let cached: { key: string; provider: AiProvider } | null = null;

export function getAiProvider(): AiProvider {
  const kind = activeAiProvider();
  // Never fall back to the offline analyzer silently: callers check aiConfigured() first.
  if (kind === "none") throw new AiError("unavailable", "AI analysis is not configured");
  const key = `${kind}:${env.anthropicModel}:${env.anthropicEffort}`;
  if (cached?.key === key) return cached.provider;
  const provider: AiProvider =
    kind === "anthropic" && env.anthropicKey
      ? new AnthropicProvider(env.anthropicKey, env.anthropicModel, env.anthropicEffort)
      : new MockProvider();
  cached = { key, provider };
  return provider;
}

/** Real AI (or the explicitly requested test analyzer) is available. */
export const aiConfigured = () => activeAiProvider() !== "none";

export * from "./provider";
