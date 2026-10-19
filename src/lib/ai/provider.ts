import type { AnalysisOutput, Comparable, Item, PricingOutput } from "../types";

export interface AiImage {
  data: Buffer;
  mediaType: "image/jpeg" | "image/png" | "image/webp";
}

export interface AnalyzeInput {
  images: AiImage[];
  hints: {
    quick_label: string | null;
    operator_notes: string | null;
    quantity: number;
  };
  /** For logging/testing hooks only; never sent to the model. */
  itemId?: string;
}

export interface PriceInput {
  item: Item;
  /** Only comparables the pricing engine considers usable. */
  comparables: Comparable[];
  saleLocation: string | null;
}

export interface AiUsage {
  input_tokens: number | null;
  output_tokens: number | null;
  estimated_cost_usd: number | null;
}

export interface AiResult<T> {
  output: T;
  model: string;
  usage: AiUsage | null;
}

export type RawPricingOutput = Omit<PricingOutput, "warnings">;

/**
 * An AI provider. Add a new provider by implementing this interface and
 * registering it in lib/ai/index.ts.
 */
export interface AiProvider {
  readonly name: string;
  readonly model: string;
  analyzeItem(input: AnalyzeInput): Promise<AiResult<AnalysisOutput>>;
  priceItem(input: PriceInput): Promise<AiResult<RawPricingOutput>>;
}

export type AiErrorCode =
  | "auth"
  | "rate_limit"
  | "timeout"
  | "unavailable"
  | "malformed"
  | "refused"
  | "bad_request"
  | "no_photos"
  | "simulated"
  | "unknown";

const USER_MESSAGES: Record<AiErrorCode, string> = {
  auth: "The AI service rejected the API key. Check the AI key in the server settings, then retry.",
  rate_limit: "The AI service is busy or the usage quota was reached. Wait a minute, then retry.",
  timeout: "The AI service took too long to respond. Retry analysis.",
  unavailable: "The AI service is temporarily unavailable. Retry in a moment.",
  malformed: "The AI returned a result we couldn't read. Retry analysis.",
  refused: "The AI declined to analyze these photos. Try different photos or fill in the details manually.",
  bad_request: "The AI service couldn't process these photos. Try re-uploading them as JPEG.",
  no_photos: "Add at least one photo before analysis.",
  simulated: "Simulated AI failure (testing mode). Retry analysis.",
  unknown: "Something went wrong during analysis. Retry analysis.",
};

export class AiError extends Error {
  constructor(
    public code: AiErrorCode,
    detail?: string,
  ) {
    super(detail ?? USER_MESSAGES[code]);
  }
  get userMessage() {
    return USER_MESSAGES[this.code];
  }
}

/** USD per million tokens. Update when pricing changes. */
const MODEL_PRICES: Record<string, { input: number; output: number }> = {
  "claude-fable-5-1": { input: 10, output: 50 },
  "claude-fable-5": { input: 10, output: 50 },
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-opus-5": { input: 5, output: 25 },
  "claude-opus-4-8": { input: 5, output: 25 },
  "claude-sonnet-5": { input: 2, output: 10 },
  "claude-sonnet-4-6": { input: 3, output: 15 },
  "claude-haiku-4-5": { input: 1, output: 5 },
};

export function estimateCost(model: string, input: number | null, output: number | null): number | null {
  const price = MODEL_PRICES[model];
  if (!price || input == null || output == null) return null;
  return Math.round(((input * price.input + output * price.output) / 1_000_000) * 100000) / 100000;
}
