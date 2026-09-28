/**
 * Exercises the real Anthropic provider code against a local fake API
 * server: request shape, structured-output parsing, and error mapping.
 * No network access or API key is needed.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AnthropicProvider } from "@/lib/ai/anthropic";
import { AiError } from "@/lib/ai/provider";
import { makeComp, makeItem } from "./factories";

type Reply = { status: number; body: unknown; headers?: Record<string, string> };
let nextReply: Reply;
let lastRequest: { url: string; headers: http.IncomingHttpHeaders; body: Record<string, unknown> } | null = null;
let server: http.Server;
let baseURL: string;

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

const message = (text: string, stop_reason = "end_turn") => ({
  id: "msg_test",
  type: "message",
  role: "assistant",
  model: "claude-opus-5",
  content: [{ type: "text", text }],
  stop_reason,
  stop_sequence: null,
  usage: { input_tokens: 2000, output_tokens: 400 },
});

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      lastRequest = { url: req.url ?? "", headers: req.headers, body: raw ? JSON.parse(raw) : {} };
      res.writeHead(nextReply.status, { "content-type": "application/json", "x-should-retry": "false", ...nextReply.headers });
      res.end(JSON.stringify(nextReply.body));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

const provider = () => new AnthropicProvider("test-key", "claude-opus-5", "medium", { baseURL, maxRetries: 0 });
const image = { data: Buffer.from("fake-jpeg"), mediaType: "image/jpeg" as const };

describe("AnthropicProvider (against a fake API)", () => {
  it("sends all photos with a JSON-schema output format and parses the structured result", async () => {
    nextReply = { status: 200, body: message(JSON.stringify(analysis)) };
    const result = await provider().analyzeItem({ images: [image, image, image], hints: { quick_label: "lamp", operator_notes: null, quantity: 1 } });
    expect(result.output.title).toBe("Brass table lamp");
    expect(result.usage?.input_tokens).toBe(2000);
    expect(result.usage?.estimated_cost_usd).toBeCloseTo((2000 * 5 + 400 * 25) / 1e6, 6);

    const body = lastRequest!.body as { model: string; messages: { content: { type: string }[] }[]; output_config: { format: { type: string } }; fallbacks: string; thinking: unknown };
    expect(lastRequest!.url).toContain("/v1/messages");
    expect(body.model).toBe("claude-opus-5");
    expect(body.messages[0].content.filter((c) => c.type === "image")).toHaveLength(3);
    expect(body.output_config.format.type).toBe("json_schema");
    expect(body.fallbacks).toBe("default");
    expect(body.thinking).toEqual({ type: "adaptive" });
    expect(String(lastRequest!.headers["anthropic-beta"])).toContain("server-side-fallback-2026-07-01");
    expect(lastRequest!.headers["x-api-key"]).toBe("test-key");
  });

  it("maps comparable refs (C1, C2) back to real ids and marks invented refs", async () => {
    const a = makeComp();
    const b = makeComp({ price_type: "asking" });
    nextReply = {
      status: 200,
      body: message(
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
    };
    const r = await provider().priceItem({ item: makeItem(), comparables: [a, b], saleLocation: "Springfield, IL" });
    expect(r.output.relevant_comp_ids).toEqual([a.id, b.id, "unknown:C7"]);
    const prompt = JSON.stringify(lastRequest!.body);
    expect(prompt).toContain("price_type: SOLD");
    expect(prompt).toContain("price_type: ASKING");
  });

  it("treats unparseable output as malformed", async () => {
    nextReply = { status: 200, body: message("{not json") };
    await expect(provider().analyzeItem({ images: [image], hints: { quick_label: null, operator_notes: null, quantity: 1 } })).rejects.toMatchObject({ code: "malformed" });
  });

  it("maps refusals, auth, quota and outage errors to friendly codes", async () => {
    const run = () => provider().analyzeItem({ images: [image], hints: { quick_label: null, operator_notes: null, quantity: 1 } });
    nextReply = { status: 200, body: message("", "refusal") };
    await expect(run()).rejects.toMatchObject({ code: "refused" });
    nextReply = { status: 401, body: { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } } };
    await expect(run()).rejects.toMatchObject({ code: "auth" });
    nextReply = { status: 429, body: { type: "error", error: { type: "rate_limit_error", message: "slow down" } } };
    await expect(run()).rejects.toMatchObject({ code: "rate_limit" });
    nextReply = { status: 529, body: { type: "error", error: { type: "overloaded_error", message: "overloaded" } } };
    await expect(run()).rejects.toMatchObject({ code: "unavailable" });
    const err = await run().catch((e) => e);
    expect(err).toBeInstanceOf(AiError);
    expect((err as AiError).userMessage).not.toMatch(/500|529|Internal/);
  });

  it("refuses to run without photos", async () => {
    await expect(provider().analyzeItem({ images: [], hints: { quick_label: null, operator_notes: null, quantity: 1 } })).rejects.toMatchObject({ code: "no_photos" });
  });
});
