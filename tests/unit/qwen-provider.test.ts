/**
 * Exercises the Qwen provider code against a local fake OpenAI-compatible
 * server: request shape, JSON parsing and validation, and error mapping.
 * No network access or API key is needed.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { QwenProvider } from "@/lib/ai/qwen";
import { makeComp, makeItem } from "./factories";

type Reply = { status: number; body: unknown };
let replies: Reply[] = [];
let requests: { url: string; headers: http.IncomingHttpHeaders; body: Record<string, unknown> }[] = [];
let server: http.Server;
let baseUrl: string;

const analysis = {
  title: "Brass table lamp",
  category: "Lighting",
  description: "Brass-toned lamp; label appears to read 'UL LISTED'.",
  brand: null,
  model: null,
  material: "Brass (appears)",
  dimensions_if_visible: null,
  condition_assessment: { grade: "fair", summary: "Tarnish on base; operation not tested." },
  quantity: 1,
  is_group: false,
  field_basis: { brand: "unknown", model: "unknown", material: "inferred", era: "unknown" },
  era_or_age: null,
  visible_identifiers: [{ kind: "label", text: "UL LISTED" }],
  identification_evidence: [{ statement: "Label appears to read 'UL LISTED'.", basis: "observed" }],
  missing_information: ["Check for maker's mark"],
  search_terms_for_comparables: ["brass table lamp"],
  special_review_recommended: false,
  special_review_reason: null,
};

const completion = (content: string, finish_reason = "stop") => ({
  model: "qwen-vl-max",
  choices: [{ finish_reason, message: { role: "assistant", content } }],
  usage: { prompt_tokens: 3000, completion_tokens: 500 },
});

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      requests.push({ url: req.url ?? "", headers: req.headers, body: raw ? JSON.parse(raw) : {} });
      const reply = replies.shift() ?? { status: 500, body: { error: { message: "no reply queued" } } };
      res.writeHead(reply.status, { "content-type": "application/json" });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

const provider = (prices: { input: number; output: number } | null = null) => new QwenProvider("test-key", "qwen-vl-max", baseUrl, prices, { maxRetries: 0 });
const image = { data: Buffer.from("fake-jpeg"), mediaType: "image/jpeg" as const };
const run = () => provider().analyzeItem({ images: [image], hints: { quick_label: null, operator_notes: null, quantity: 1 } });
const reset = (...r: Reply[]) => {
  replies = r;
  requests = [];
};

describe("QwenProvider (against a fake API)", () => {
  it("sends every photo as an image with JSON mode and the schema, and parses the result", async () => {
    reset({ status: 200, body: completion(JSON.stringify(analysis)) });
    const result = await provider({ input: 1, output: 4 }).analyzeItem({ images: [image, image, image], hints: { quick_label: "lamp", operator_notes: null, quantity: 1 } });
    expect(result.output.title).toBe("Brass table lamp");
    expect(result.model).toBe("qwen-vl-max");
    expect(result.usage).toEqual({ input_tokens: 3000, output_tokens: 500, estimated_cost_usd: (3000 * 1 + 500 * 4) / 1e6 });

    const req = requests[0];
    expect(req.url).toBe("/chat/completions");
    expect(req.headers.authorization).toBe("Bearer test-key");
    const body = req.body as { model: string; response_format: { type: string }; messages: { role: string; content: unknown }[] };
    expect(body.model).toBe("qwen-vl-max");
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.messages[0].role).toBe("system");
    expect(String(body.messages[0].content)).toContain("JSON Schema");
    const parts = body.messages[1].content as { type: string; image_url?: { url: string } }[];
    expect(parts.filter((p) => p.type === "image_url")).toHaveLength(3);
    expect(parts.find((p) => p.type === "image_url")!.image_url!.url).toMatch(/^data:image\/jpeg;base64,/);
  });

  it("accepts JSON wrapped in a code fence, and leaves cost untracked without prices", async () => {
    reset({ status: 200, body: completion("```json\n" + JSON.stringify(analysis) + "\n```") });
    const result = await run();
    expect(result.output.category).toBe("Lighting");
    expect(result.usage?.estimated_cost_usd).toBeNull();
  });

  it("retries once without JSON mode when the model doesn't support it", async () => {
    reset({ status: 400, body: { error: { message: "The response_format parameter is not supported by this model" } } }, { status: 200, body: completion(JSON.stringify(analysis)) });
    await expect(run()).resolves.toBeTruthy();
    expect(requests).toHaveLength(2);
    expect(requests[1].body.response_format).toBeUndefined();
  });

  it("maps comparable references back to ids when pricing", async () => {
    const a = makeComp({ price_type: "sold" });
    const b = makeComp({ price_type: "asking" });
    reset({
      status: 200,
      body: completion(
        JSON.stringify({
          suggested_low: 30,
          suggested_high: 45,
          suggested_tag_price: 40,
          evidence_quality: "moderate",
          rationale: "C1 sold at $50; C2 is an asking price.",
          relevant_comp_ids: ["C1", "C2", "C7"],
          excluded_comp_ids: [],
          important_differences: [],
          missing_information: [],
          specialist_review_recommended: false,
        }),
      ),
    });
    const r = await provider().priceItem({ item: makeItem(), comparables: [a, b], saleLocation: "Springfield, IL" });
    expect(r.output.relevant_comp_ids).toEqual([a.id, b.id, "unknown:C7"]);
    const prompt = JSON.stringify(requests[0].body);
    expect(prompt).toContain("price_type: SOLD");
    expect(prompt).toContain("price_type: ASKING");
  });

  it("rejects output that isn't valid JSON or doesn't match the schema", async () => {
    reset({ status: 200, body: completion("{not json") });
    await expect(run()).rejects.toMatchObject({ code: "malformed" });
    reset({ status: 200, body: completion(JSON.stringify({ title: "Lamp" })) });
    await expect(run()).rejects.toMatchObject({ code: "malformed" });
    reset({ status: 200, body: completion(JSON.stringify(analysis).slice(0, 50), "length") });
    await expect(run()).rejects.toMatchObject({ code: "malformed" });
  });

  it("maps auth, quota, safety and outage errors to friendly codes", async () => {
    reset({ status: 401, body: { error: { message: "Incorrect API key provided." } } });
    await expect(run()).rejects.toMatchObject({ code: "auth" });
    reset({ status: 429, body: { error: { message: "Requests rate limit exceeded" } } });
    await expect(run()).rejects.toMatchObject({ code: "rate_limit" });
    reset({ status: 400, body: { error: { message: "Input data may contain inappropriate content.", code: "data_inspection_failed" } } });
    await expect(run()).rejects.toMatchObject({ code: "refused" });
    reset({ status: 200, body: completion("", "content_filter") });
    await expect(run()).rejects.toMatchObject({ code: "refused" });
    reset({ status: 503, body: { error: { message: "Service unavailable" } } });
    const err = await run().catch((e) => e);
    expect(err).toMatchObject({ code: "unavailable" });
    expect(err.userMessage).not.toMatch(/503|Qwen API/);
  });
});

describe("choosing the AI service", () => {
  it("uses Qwen when AI_PROVIDER=qwen, Anthropic by default, and never a service without a key", async () => {
    const saved = { ...process.env };
    const { vi } = await import("vitest");
    const pick = async (vars: Record<string, string | undefined>) => {
      for (const k of ["AI_PROVIDER", "ANTHROPIC_API_KEY", "QWEN_API_KEY", "DASHSCOPE_API_KEY"]) delete process.env[k];
      Object.assign(process.env, vars);
      vi.resetModules();
      return (await import("@/lib/env")).activeAiProvider();
    };
    expect(await pick({ ANTHROPIC_API_KEY: "a", QWEN_API_KEY: "q" })).toBe("anthropic");
    expect(await pick({ ANTHROPIC_API_KEY: "a", QWEN_API_KEY: "q", AI_PROVIDER: "qwen" })).toBe("qwen");
    expect(await pick({ QWEN_API_KEY: "q" })).toBe("qwen");
    expect(await pick({ DASHSCOPE_API_KEY: "q", AI_PROVIDER: "qwen" })).toBe("qwen");
    expect(await pick({ ANTHROPIC_API_KEY: "a", AI_PROVIDER: "qwen" })).toBe("none");
    expect(await pick({})).toBe("none");
    process.env = saved;
    vi.resetModules();
  });
});
