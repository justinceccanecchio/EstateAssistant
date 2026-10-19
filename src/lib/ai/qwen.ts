import "server-only";
import { z } from "zod";
import { AnalysisOutputSchema, PricingOutputSchema, type AnalysisOutput } from "../schemas";
import { AiError, type AiProvider, type AiResult, type AnalyzeInput, type PriceInput, type RawPricingOutput } from "./provider";
import { ANALYSIS_SYSTEM_PROMPT, PRICING_SYSTEM_PROMPT } from "./prompts";
import { analysisRequestText, mapPricingRefs, MAX_IMAGES, pricingRequest } from "./request-text";

type Part = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

interface ChatResponse {
  model?: string;
  choices?: { finish_reason?: string; message?: { content?: string | { type: string; text?: string }[] | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string; code?: string };
}

/** USD per million tokens, from QWEN_PRICE_INPUT / QWEN_PRICE_OUTPUT; null when not set (cost then shows as not tracked). */
export type QwenPrices = { input: number; output: number } | null;

/**
 * Qwen vision models on Alibaba Cloud Model Studio (DashScope), through its
 * OpenAI-compatible Chat Completions endpoint. Same prompts as the Claude
 * provider. The JSON schema is given in the instructions and every response
 * is validated with Zod before it touches the database.
 */
export class QwenProvider implements AiProvider {
  readonly name = "qwen";

  constructor(
    private apiKey: string,
    readonly model: string,
    private baseUrl: string,
    private prices: QwenPrices = null,
    private options: { maxRetries?: number; timeoutMs?: number } = {},
  ) {}

  async analyzeItem(input: AnalyzeInput): Promise<AiResult<AnalysisOutput>> {
    if (!input.images.length) throw new AiError("no_photos");
    const images = input.images.slice(0, MAX_IMAGES);
    const content: Part[] = [];
    images.forEach((img, i) => {
      content.push({ type: "text", text: `Photo ${i + 1}:` });
      content.push({ type: "image_url", image_url: { url: `data:${img.mediaType};base64,${img.data.toString("base64")}` } });
    });
    content.push({ type: "text", text: analysisRequestText(input, images.length) });
    return this.structured(ANALYSIS_SYSTEM_PROMPT, content, AnalysisOutputSchema);
  }

  async priceItem(input: PriceInput): Promise<AiResult<RawPricingOutput>> {
    const { prompt, refToId } = pricingRequest(input);
    const result = await this.structured(PRICING_SYSTEM_PROMPT, [{ type: "text", text: prompt }], PricingOutputSchema);
    return { ...result, output: mapPricingRefs(result.output, refToId) };
  }

  private async structured<S extends z.ZodType>(system: string, content: Part[], schema: S): Promise<AiResult<z.infer<S>>> {
    const instructions = `${system}\n\nRespond with a single JSON object and nothing else (no prose, no code fences). It must match this JSON Schema exactly:\n${JSON.stringify(z.toJSONSchema(schema))}`;
    const body = {
      model: this.model,
      messages: [
        { role: "system", content: instructions },
        { role: "user", content },
      ],
      response_format: { type: "json_object" },
      temperature: 0.2,
      max_tokens: 8000,
    };
    const response = await this.send(body);
    const choice = response.choices?.[0];
    if (choice?.finish_reason === "content_filter") throw new AiError("refused");
    if (choice?.finish_reason === "length") throw new AiError("malformed", "AI response was cut off");
    const raw = choice?.message?.content;
    const text = (typeof raw === "string" ? raw : (raw ?? []).map((p) => p.text ?? "").join("")).trim();
    let json: unknown;
    try {
      json = JSON.parse(text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
    } catch {
      throw new AiError("malformed", "AI response was not valid JSON");
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new AiError("malformed", `AI response failed validation: ${parsed.error.message.slice(0, 300)}`);
    const input_tokens = response.usage?.prompt_tokens ?? null;
    const output_tokens = response.usage?.completion_tokens ?? null;
    const cost =
      this.prices && input_tokens != null && output_tokens != null
        ? Math.round(((input_tokens * this.prices.input + output_tokens * this.prices.output) / 1_000_000) * 100000) / 100000
        : null;
    return { output: parsed.data as z.infer<S>, model: response.model ?? this.model, usage: { input_tokens, output_tokens, estimated_cost_usd: cost } };
  }

  /** POST with retries for busy/unavailable responses; some models refuse JSON mode, so it is dropped once if rejected. */
  private async send(body: Record<string, unknown>): Promise<ChatResponse> {
    const maxRetries = this.options.maxRetries ?? 2;
    let payload = body;
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(`${this.baseUrl}/chat/completions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.apiKey}` },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(this.options.timeoutMs ?? 120_000),
        });
      } catch (err) {
        if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) throw new AiError("timeout", err.message);
        if (attempt < maxRetries) {
          await sleep(1000 * 2 ** attempt);
          continue;
        }
        throw new AiError("unavailable", err instanceof Error ? err.message : String(err));
      }
      const data = (await res.json().catch(() => ({}))) as ChatResponse;
      if (res.ok) return data;
      const detail = `Qwen API ${res.status}: ${data.error?.message ?? res.statusText}`.slice(0, 300);
      if (res.status === 400 && payload.response_format && /response_format|json/i.test(data.error?.message ?? "")) {
        const { response_format: _dropped, ...rest } = payload;
        void _dropped;
        payload = rest;
        continue;
      }
      if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
        await sleep(1000 * 2 ** attempt);
        continue;
      }
      if (res.status === 401 || res.status === 403) throw new AiError("auth", detail);
      if (res.status === 429) throw new AiError("rate_limit", detail);
      if (res.status === 400) throw new AiError(/inappropriate|data_inspection|safety/i.test(detail) ? "refused" : "bad_request", detail);
      if (res.status >= 500) throw new AiError("unavailable", detail);
      throw new AiError("unknown", detail);
    }
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
