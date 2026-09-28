import "server-only";
import { activeAiProvider, env } from "../env";
import { AnthropicProvider } from "./anthropic";
import { MockProvider } from "./mock";
import type { AiProvider } from "./provider";

let cached: { key: string; provider: AiProvider } | null = null;

export function getAiProvider(): AiProvider {
  const kind = activeAiProvider();
  const key = `${kind}:${env.anthropicModel}:${env.anthropicEffort}`;
  if (cached?.key === key) return cached.provider;
  const provider: AiProvider =
    kind === "anthropic" && env.anthropicKey
      ? new AnthropicProvider(env.anthropicKey, env.anthropicModel, env.anthropicEffort)
      : new MockProvider();
  cached = { key, provider };
  return provider;
}

export * from "./provider";
