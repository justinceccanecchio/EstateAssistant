/**
 * Qwen vs. Claude description experiment (see protocol.md in this folder).
 *
 *   npx tsx --conditions=react-server docs/evidence/experiment-2026-12/run-comparison.ts --dry-run
 *   npx tsx --conditions=react-server docs/evidence/experiment-2026-12/run-comparison.ts --run
 *   npx tsx --conditions=react-server docs/evidence/experiment-2026-12/run-comparison.ts --rerun 3:qwen   (a failed call only)
 *   add --exclude 3 to pause an item
 *
 * Run from the repository root. It never touches the database, storage or production:
 * it imports only the app's AI provider classes, prompts and output normalization.
 *
 * --dry-run makes no network calls: it prepares the inputs, fixes the random plan
 *   and prints the budget check.
 * --run makes the paid calls in the plan's order, one at a time, stopping before any
 *   call that could take the total past the cap.
 *
 * Private files (Git-ignored, under .data-experiment/):
 *   photos/itemN.jpg       originals as supplied
 *   inputs/itemN.jpg       the exact bytes sent to BOTH models (the app's upload processing)
 *   plan.json              call order (no A/B labels)
 *   key.json               A/B label -> model. Don't open until scoring is finished.
 *   raw/                   unblinded raw outputs
 *   outputs/itemN-A.md     blinded outputs for scorers
 * Unblinded measurements go to run-log.csv in this folder. It shows models but no A/B labels.
 */
import { createHash, randomInt } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { AnthropicProvider } from "../../../src/lib/ai/anthropic";
import { QwenProvider } from "../../../src/lib/ai/qwen";
import { normalizeAnalysis } from "../../../src/lib/ai/normalize";
import { AiError, type AnalyzeInput } from "../../../src/lib/ai/provider";
import { analysisRequestText } from "../../../src/lib/ai/request-text";
import { ANALYSIS_PROMPT_VERSION } from "../../../src/lib/ai/prompts";

const ROOT = process.cwd();
const PRIVATE = path.join(ROOT, ".data-experiment");
const EVIDENCE = path.join(ROOT, "docs/evidence/experiment-2026-12");
const RUN_LOG = path.join(EVIDENCE, "run-log.csv");
const ITEMS = [1, 2, 3, 4, 5];

/* ---- Fixed settings (match protocol.md) ---- */
const CAP_USD = 1.0;
const MODELS = {
  claude: { id: "claude-sonnet-5", effort: "medium" as const, rates: { input: 2, output: 10 }, maxOutput: 16_000 },
  qwen: { id: "qwen3-vl-plus", rates: { input: 0.2, output: 1.6 }, maxOutput: 8_000 },
} as const;
type ModelKey = keyof typeof MODELS;
/** Generous input bound per request (measured averages: about 6,000 for Claude, about 4,100 for Qwen). */
const WORST_INPUT_TOKENS = 10_000;
/**
 * Automatic retries are disabled (maxRetries 0), so Claude makes exactly one HTTP request per call.
 * Qwen can still send one extra request if the API rejects JSON mode (built into the app's provider),
 * so its worst case allows two billed requests.
 */
const MAX_HTTP_ATTEMPTS: Record<ModelKey, number> = { claude: 1, qwen: 2 };
const worstCaseUsd = (m: ModelKey) =>
  (MAX_HTTP_ATTEMPTS[m] * (WORST_INPUT_TOKENS * MODELS[m].rates.input + MODELS[m].maxOutput * MODELS[m].rates.output)) / 1_000_000;
const estimateUsd = (m: ModelKey, inp: number | null, out: number | null) =>
  inp == null || out == null ? null : (inp * MODELS[m].rates.input + out * MODELS[m].rates.output) / 1_000_000;

/* ---- Helpers ---- */
const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const csv = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const LOG_HEADER =
  "item,model,response_model,run_order,started_at,completed_at,latency_ms,input_tokens,output_tokens,estimated_cost_usd,price_rates_used,status,error_code,http_attempts,photo_count,photo_bytes_sha256";

function readLog(): Record<string, string>[] {
  if (!existsSync(RUN_LOG)) return [];
  const [header, ...rows] = readFileSync(RUN_LOG, "utf8").trim().split("\n");
  const cols = header.split(",");
  // Cells written by this script never contain commas except quoted error codes; parse simply.
  return rows.filter(Boolean).map((r) => {
    const cells = r.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"'));
    return Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? ""]));
  });
}

/** Spend so far. A failed call counts at its worst case, since it may have been billed. */
function spentSoFar(log: Record<string, string>[]) {
  return log.reduce((sum, r) => sum + (r.status === "succeeded" ? Number(r.estimated_cost_usd) || 0 : worstCaseUsd(r.model as ModelKey)), 0);
}

/** The app's own upload processing (src/lib/services/photos.ts processUpload), without the database. */
async function prepareInput(item: number): Promise<{ data: Buffer; width: number; height: number }> {
  const src = path.join(PRIVATE, "photos", `item${item}.jpg`);
  const out = path.join(PRIVATE, "inputs", `item${item}.jpg`);
  if (!existsSync(out)) {
    const { data } = await sharp(readFileSync(src), { failOn: "error" })
      .rotate()
      .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    writeFileSync(out, data); // written once, so every call reuses the same bytes
  }
  const data = readFileSync(out);
  const meta = await sharp(data).metadata();
  return { data, width: meta.width ?? 0, height: meta.height ?? 0 };
}

type Plan = { created_at: string; order: { item: number; model: ModelKey }[] };
type Key = Record<string, Record<"A" | "B", ModelKey>>;

function loadOrCreatePlan(): { plan: Plan; key: Key } {
  const planFile = path.join(PRIVATE, "plan.json");
  const keyFile = path.join(PRIVATE, "key.json");
  if (existsSync(planFile) && existsSync(keyFile)) {
    return { plan: JSON.parse(readFileSync(planFile, "utf8")), key: JSON.parse(readFileSync(keyFile, "utf8")) };
  }
  const order = ITEMS.flatMap((item) => (["claude", "qwen"] as ModelKey[]).map((model) => ({ item, model })));
  for (let i = order.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const key: Key = {};
  for (const item of ITEMS) key[item] = randomInt(2) ? { A: "claude", B: "qwen" } : { A: "qwen", B: "claude" };
  const plan: Plan = { created_at: new Date().toISOString(), order };
  writeFileSync(planFile, JSON.stringify(plan, null, 2));
  writeFileSync(keyFile, JSON.stringify(key, null, 2));
  return { plan, key };
}

/** Same layout, field order and wording for both models, so the format can't reveal which is which. */
function renderBlinded(item: number, label: string, a: ReturnType<typeof normalizeAnalysis>) {
  const val = (v: unknown): string => {
    if (v == null || v === "") return "—";
    if (Array.isArray(v)) return v.length ? "\n" + v.map((x) => `  - ${typeof x === "object" ? Object.values(x as object).join(": ") : x}`).join("\n") : "—";
    if (typeof v === "object") return Object.entries(v as object).map(([k, x]) => `${k}: ${x ?? "—"}`).join("; ");
    return String(v);
  };
  const lines = Object.entries(a)
    .filter(([k]) => k !== "value_estimate")
    .map(([k, v]) => `- **${k.replace(/_/g, " ")}:** ${val(v)}`);
  const ve = a.value_estimate;
  return [
    `# Item ${item}: output ${label}`,
    `Photo: item${item}.jpg`,
    "",
    ...lines,
    "",
    "## Value estimate (record only, not scored)",
    ve ? `$${ve.low ?? "?"}–$${ve.high ?? "?"} (confidence ${ve.confidence}). ${ve.reasoning}` : "—",
    "",
  ].join("\n");
}

async function main() {
  const args = process.argv.slice(2);
  const mode = args.includes("--run") ? "run" : args.includes("--rerun") ? "rerun" : "dry-run";
  for (const d of ["inputs", "raw", "outputs"]) mkdirSync(path.join(PRIVATE, d), { recursive: true });
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");

  // --exclude 3 pauses an item (e.g. until a cropped photo is supplied); it can be run later.
  const excluded = new Set(args.flatMap((a, i) => (args[i - 1] === "--exclude" ? a.split(",").map(Number) : [])));
  const inputs = new Map<number, { data: Buffer; width: number; height: number }>();
  for (const item of ITEMS) if (!excluded.has(item)) inputs.set(item, await prepareInput(item));
  const { plan, key } = loadOrCreatePlan();
  if (!existsSync(RUN_LOG) || !readFileSync(RUN_LOG, "utf8").startsWith(LOG_HEADER)) writeFileSync(RUN_LOG, LOG_HEADER + "\n");
  const log = readLog();

  const hints: AnalyzeInput["hints"] = { quick_label: null, operator_notes: null, quantity: 1 };
  const worstAll = plan.order.filter((c) => !excluded.has(c.item)).reduce((s, c) => s + worstCaseUsd(c.model), 0);
  console.log(`Prompt version: ${ANALYSIS_PROMPT_VERSION}. Hints: none.`);
  console.log(`Request text sent after the photo (both models):\n---\n${analysisRequestText({ images: [], hints }, 1)}\n---`);
  if (excluded.size) console.log(`Paused (not run): item ${[...excluded].join(", ")}`);
  for (const item of ITEMS.filter((n) => !excluded.has(n))) {
    const i = inputs.get(item)!;
    console.log(`item${item}.jpg -> ${i.width}x${i.height}, ${(i.data.length / 1024).toFixed(0)} KB, sha256 ${sha256(i.data).slice(0, 16)}…`);
  }
  console.log(`Call order: ${plan.order.map((c, n) => `${n + 1}. item${c.item}/${c.model}`).join("  ")}`);
  console.log(
    `Budget: worst case for the ${plan.order.filter((c) => !excluded.has(c.item)).length} calls to run $${worstAll.toFixed(2)} (Claude $${worstCaseUsd("claude").toFixed(3)} per call, Qwen $${worstCaseUsd("qwen").toFixed(3)}); cap $${CAP_USD.toFixed(2)}; spent so far $${spentSoFar(log).toFixed(4)}.`,
  );
  if (mode === "dry-run") {
    console.log("Dry run: no API calls made. Use --run to execute.");
    return;
  }

  const anthropicKey = process.env.ANTHROPIC_API_KEY?.trim();
  const qwenKey = process.env.QWEN_API_KEY?.trim();
  if (!anthropicKey || !qwenKey) throw new Error("ANTHROPIC_API_KEY and QWEN_API_KEY must both be set in .env.local.");
  const qwenBase = (process.env.QWEN_BASE_URL?.trim() || "https://dashscope-intl.aliyuncs.com/compatible-mode/v1").replace(/\/$/, "");
  // Count every HTTP request to either AI API, so each attempt is recorded (installed before the clients are built).
  let httpAttempts = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = ((input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (/api\.anthropic\.com|dashscope/.test(url)) httpAttempts++;
    return realFetch(input, init);
  }) as typeof fetch;
  const providers = {
    claude: new AnthropicProvider(anthropicKey, MODELS.claude.id, MODELS.claude.effort, { maxRetries: 0 }),
    qwen: new QwenProvider(qwenKey, MODELS.qwen.id, qwenBase, MODELS.qwen.rates, { maxRetries: 0 }),
  };

  let calls = plan.order.filter((c) => !excluded.has(c.item));
  if (mode === "rerun") {
    const [item, model] = (args[args.indexOf("--rerun") + 1] ?? "").split(":");
    const prior = log.filter((r) => r.item === item && r.model === model);
    if (!prior.length || prior.some((r) => r.status === "succeeded")) throw new Error("--rerun is only for a call that was made and failed.");
    calls = plan.order.filter((c) => String(c.item) === item && c.model === model);
  }

  for (const call of calls) {
    const done = log.some((r) => Number(r.item) === call.item && r.model === call.model && r.status === "succeeded");
    const attempted = log.some((r) => Number(r.item) === call.item && r.model === call.model);
    if (done || (attempted && mode !== "rerun")) {
      console.log(`skip item${call.item}/${call.model}: already ${done ? "done" : "attempted (use --rerun)"}`);
      continue;
    }
    const spent = spentSoFar(readLog());
    if (spent + worstCaseUsd(call.model) > CAP_USD) {
      console.log(`STOP: item${call.item}/${call.model} could take spend past the $${CAP_USD} cap (spent $${spent.toFixed(4)}).`);
      break;
    }

    const input = inputs.get(call.item)!;
    httpAttempts = 0;
    const started = new Date();
    let row: unknown[];
    try {
      const result = await providers[call.model].analyzeItem({ images: [{ data: input.data, mediaType: "image/jpeg" }], hints });
      const completed = new Date();
      const analysis = normalizeAnalysis(result.output);
      const label = (Object.entries(key[call.item]) as [string, ModelKey][]).find(([, m]) => m === call.model)![0];
      writeFileSync(path.join(PRIVATE, "raw", `item${call.item}-${call.model}.json`), JSON.stringify({ response_model: result.model, usage: result.usage, output: result.output }, null, 2));
      writeFileSync(path.join(PRIVATE, "outputs", `item${call.item}-${label}.md`), renderBlinded(call.item, label, analysis));
      const { input_tokens, output_tokens } = result.usage;
      row = [call.item, call.model, result.model, plan.order.indexOf(call) + 1, started.toISOString(), completed.toISOString(), completed.getTime() - started.getTime(), input_tokens, output_tokens, estimateUsd(call.model, input_tokens, output_tokens)?.toFixed(6), `${MODELS[call.model].rates.input}/${MODELS[call.model].rates.output} per 1M`, "succeeded", "", httpAttempts, 1, sha256(input.data)];
      console.log(`ok   item${call.item}/${call.model}: ${row[6]} ms, ${input_tokens}/${output_tokens} tokens, ${httpAttempts} HTTP request(s)`);
    } catch (err) {
      const completed = new Date();
      const code = err instanceof AiError ? err.code : "script_error";
      row = [call.item, call.model, "", plan.order.indexOf(call) + 1, started.toISOString(), completed.toISOString(), completed.getTime() - started.getTime(), "", "", "", `${MODELS[call.model].rates.input}/${MODELS[call.model].rates.output} per 1M`, "failed", code, httpAttempts, 1, sha256(input.data)];
      console.log(`FAIL item${call.item}/${call.model}: ${code} after ${httpAttempts} HTTP request(s). Recorded; not replaced.`);
    }
    appendFileSync(RUN_LOG, row.map(csv).join(",") + "\n");
  }
  console.log(`Total estimated spend: $${spentSoFar(readLog()).toFixed(4)} (failed calls counted at worst case).`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
