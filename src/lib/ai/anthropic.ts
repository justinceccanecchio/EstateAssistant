import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { AnalysisOutputSchema, PricingOutputSchema, type AnalysisOutput } from "../schemas";
import { AiError, estimateCost, type AiProvider, type AiResult, type AnalyzeInput, type PriceInput, type RawPricingOutput } from "./provider";
import { ANALYSIS_SYSTEM_PROMPT, PRICING_SYSTEM_PROMPT } from "./prompts";
import { analysisRequestText, mapPricingRefs, MAX_IMAGES, pricingRequest } from "./request-text";

/**
 * Claude vision provider. Uses structured outputs (JSON schema generated from
 * Zod) so responses are validated before they touch the database.
 */
export class AnthropicProvider implements AiProvider {
  readonly name = "anthropic";
  private client: Anthropic;

  constructor(
    apiKey: string,
    readonly model: string,
    private effort: "low" | "medium" | "high",
    options: { baseURL?: string; maxRetries?: number } = {},
  ) {
    this.client = new Anthropic({ apiKey, timeout: 120_000, maxRetries: options.maxRetries ?? 2, baseURL: options.baseURL });
  }

  async analyzeItem(input: AnalyzeInput): Promise<AiResult<AnalysisOutput>> {
    if (!input.images.length) throw new AiError("no_photos");
    const images = input.images.slice(0, MAX_IMAGES);
    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    images.forEach((img, i) => {
      content.push({ type: "text", text: `Photo ${i + 1}:` });
      content.push({ type: "image", source: { type: "base64", media_type: img.mediaType, data: img.data.toString("base64") } });
    });
    content.push({ type: "text", text: analysisRequestText(input, images.length) });

    return this.structured(ANALYSIS_SYSTEM_PROMPT, content, AnalysisOutputSchema);
  }

  async priceItem(input: PriceInput): Promise<AiResult<RawPricingOutput>> {
    const { prompt, refToId } = pricingRequest(input);
    const result = await this.structured(PRICING_SYSTEM_PROMPT, [{ type: "text", text: prompt }], PricingOutputSchema);
    return { ...result, output: mapPricingRefs(result.output, refToId) };
  }

  private async structured<S extends z.ZodType>(
    system: string,
    content: Anthropic.Beta.BetaContentBlockParam[],
    schema: S,
  ): Promise<AiResult<z.infer<S>>> {
    // The helper builds an API-compatible JSON schema from Zod. We call
    // create() (not parse()) so stop_reason is checked before any parsing.
    const { type, schema: jsonSchema } = betaZodOutputFormat(schema);
    try {
      const response = await this.client.beta.messages.create({
        model: this.model,
        max_tokens: 16000,
        system,
        thinking: { type: "adaptive" },
        output_config: { effort: this.effort, format: { type, schema: jsonSchema } },
        // Server-side fallback if the primary model declines for policy reasons.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        messages: [{ role: "user", content }],
      });
      if (response.stop_reason === "refusal") throw new AiError("refused");
      if (response.stop_reason === "max_tokens") throw new AiError("malformed", "AI response was cut off");
      const text = response.content
        .filter((b) => b.type === "text")
        .map((b) => (b as { text: string }).text)
        .join("");
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        throw new AiError("malformed", "AI response was not valid JSON");
      }
      const parsed = schema.safeParse(json);
      if (!parsed.success) throw new AiError("malformed", `AI response failed validation: ${parsed.error.message.slice(0, 300)}`);
      const input_tokens = response.usage?.input_tokens ?? null;
      const output_tokens = response.usage?.output_tokens ?? null;
      return {
        output: parsed.data as z.infer<S>,
        model: response.model,
        usage: { input_tokens, output_tokens, estimated_cost_usd: estimateCost(response.model, input_tokens, output_tokens) },
      };
    } catch (err) {
      throw toAiError(err);
    }
  }
}

export function toAiError(err: unknown): AiError {
  if (err instanceof AiError) return err;
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return new AiError("auth", err.message);
  if (err instanceof Anthropic.RateLimitError) return new AiError("rate_limit", err.message);
  if (err instanceof Anthropic.APIConnectionTimeoutError) return new AiError("timeout", err.message);
  if (err instanceof Anthropic.APIConnectionError) return new AiError("unavailable", err.message);
  if (err instanceof Anthropic.BadRequestError) return new AiError("bad_request", err.message);
  if (err instanceof Anthropic.InternalServerError) return new AiError("unavailable", err.message);
  if (err instanceof Anthropic.APIError) {
    if (err.status === 529 || (err.status ?? 0) >= 500) return new AiError("unavailable", err.message);
    return new AiError("unknown", err.message);
  }
  if (err instanceof SyntaxError || (err instanceof Error && /parse|schema|zod/i.test(err.message))) {
    return new AiError("malformed", err.message);
  }
  return new AiError("unknown", err instanceof Error ? err.message : String(err));
}
