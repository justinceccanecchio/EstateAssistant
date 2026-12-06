# Follow-up experiment: Qwen vs. Claude item descriptions

**Status:** prepared and run on December 5, 2026. All 10 paid calls succeeded (estimated total $0.1006), and the outputs were scored blind and then unblinded. Results and the verdict (**inconclusive**) are in [`results.md`](results.md).

The design, criteria and procedure below are kept as written before the run. What actually happened is recorded under "Pre-run checks" and "Protocol deviations"; where the two differ (for example, automatic retries were disabled rather than left on), those sections take precedence.

## Question

Can Qwen (`qwen3-vl-plus`) produce useful estate-sale item descriptions at a lower cost than the Anthropic model used before the switch (`claude-sonnet-5`)?

**Out of scope:**

- **Suggested-price accuracy.** There are no verified reference prices. Each model's rough value range is recorded but not scored. See "Prices" below.
- **Supporting evidence**, kept separate rather than mixed into this result: user feedback, company trials and product fixes. See `../2026-12-05-findings.md`.

## Design

| | Decision (fixed before any run) |
|---|---|
| Items | 5 items never uploaded to EstateAssistant (local or production) and never shown to the team through either model |
| Photos | The same image files, byte for byte, sent to both models: 1–3 photos per item, the same set for both |
| Hints | None. Quick label, operator notes and quantity are left empty for both, so a hint can't give the item away. |
| Instructions | The app's own analysis instructions as shipped: `ANALYSIS_SYSTEM_PROMPT` (`analysis-v2`, `src/lib/ai/prompts.ts`) plus `analysisRequestText` (`src/lib/ai/request-text.ts`), identical text for both models |
| Known difference, recorded rather than removed | Each provider enforces the output format its own way, as in production. Claude gets a schema-constrained output with adaptive thinking at effort `medium` (`src/lib/ai/anthropic.ts`). Qwen gets the JSON schema written into the instructions, with JSON mode on and temperature 0.2 (`src/lib/ai/qwen.ts`). This tests the product as users get it, not the two models under identical settings. |
| Models | `claude-sonnet-5` (the previous model, matching the 10 local runs on September 30) and `qwen3-vl-plus` (production) |
| Runs | 1 scored run per item per model: 10 calls in total |
| Order | Randomized per item, so neither model always runs first |
| Blinding | Each item's two outputs are labeled A and B at random and rendered in the same plain template, with model names removed. The key is stored separately in `.data-experiment/key.json` (Git-ignored) and opened only after scoring is finished. |
| Scorers | At least two team members, scoring independently, then comparing. Claude Code does **not** score: it's an Anthropic model, and it has seen the candidate photos. |
| Reference truth | Filled in by the person who owns the item **before** any run: `reference-truth.csv` |

## Pre-registered success criteria

These are fixed before seeing any output. With 5 items, the result is **indicative only, not statistically significant**.

The answer is **"supported"** only if all five hold:

1. **Identification.** Qwen scores 2 ("correct") on at least 4 of 5 items, and Claude doesn't beat Qwen on more than 1 item.
2. **Unsupported claims.** Qwen has **no serious** unsupported claim, and no more than 2 minor ones across all 5 items. Serious means an invented maker or model, an invented age or authenticity, a claim that something works, or value or rarity language.
3. **Edits needed.** Qwen's average edit level is ≤ 1.5 on the 0–3 scale, and no more than 0.5 worse than Claude's.
4. **Failures.** Qwen produces no failed outputs: no unparseable or empty output after the app's built-in retries.
5. **Cost.** Qwen's estimated cost per item is lower than Claude's.

**"Not supported"** if criterion 1, 2 or 4 fails.

**"Inconclusive"** if scorers disagree on any criterion and can't settle it by discussion, if Claude is unavailable or fails so a comparison can't be made, or if criterion 3 or 5 alone fails.

## Scoring rules (`scoring-sheet.csv`)

Each output, A or B, is scored per item against `reference-truth.csv`:

- **identification (0–2):**
  - 2: correct item type, and the maker or model given wherever it's visible in the photos
  - 1: correct type, but a visible maker or model was missed, or a detail is wrong
  - 0: wrong item type
- **quantity_correct (y/n):** lots and pairs counted correctly, e.g. 4 chairs + 1 table.
- **unsupported_claims_minor / unsupported_claims_serious (counts):**
  - minor: a statement the photos don't support but which is harmless, e.g. a material stated as fact where only "appears to be" is justified
  - serious: as defined in criterion 2
  - Claims marked "appears", "likely" or "inferred" in the output don't count, unless they're wrong.
- **untested_noted (y/n/na):** for anything mechanical or electrical (clocks, pianos, lamps), the condition summary says operation wasn't tested.
- **specialist_flag_reasonable (y/n):** whether the "specialist review" flag fits the item. There's no reference answer (left unassigned in `reference-truth.csv`), so this is recorded as scorer judgment only and isn't part of any criterion.
- **edit_level (0–3):**
  - 0: approve as is
  - 1: wording tweaks only
  - 2: at least one factual field changed
  - 3: needs rewriting
- **edit_notes:** the actual edits a person would make before approving.

## Measurements recorded automatically (`run-log.csv`, not blinded, not shown to scorers)

Model, start and end time, latency in milliseconds, input and output tokens, estimated cost, status, error code, and retries.

**Estimated cost** = input tokens × input rate + output tokens × output rate, at list prices:

| Model | Input per 1M tokens | Output per 1M tokens | Source |
|---|---|---|---|
| Claude Sonnet 5 | $2 | $10 | `src/lib/ai/provider.ts:89-98` |
| Qwen `qwen3-vl-plus` (international, ≤32K input) | $0.20 | $1.60 | Alibaba Model Studio public price list. Re-check and record the date before running. |

These are estimates, not invoices. Claude's output tokens include its thinking tokens.

## Prices

Each output's `value_estimate` (low and high) is copied into `scoring-sheet.csv` for the record only. Its accuracy is **not scored** and doesn't count toward any criterion. Scorers may note "implausible" informally, as an observation.

## Budget

| | Calls | Estimated cost |
|---|---|---|
| Claude Sonnet 5, 5 items × 1 run | 5 | ≈ $0.09–$0.20 (about $0.019 per 1-photo item, from the September 30 runs; more with extra photos) |
| Qwen, 5 items × 1 run | 5 | ≈ $0.01–$0.02 (about $0.0017 per item, from production; probably covered by the free quota if it's still active) |
| **Total** | **10** | **≈ $0.10–$0.25** |
| Hard cap, including any reruns of failed calls | | **$1.00** |

## Procedure

1. The item owner photographs 5 new items and fills in `reference-truth.csv`.
2. A working Anthropic key is put in `.env.local` (the current one is rejected; see below).
3. Re-check the Qwen price, and confirm with a free model-list call that `claude-sonnet-5` is still offered.
4. Run `run-comparison.ts` from the repository root: `--dry-run` first (no calls), then `--run`. It uses the app's own provider classes, prompts and normalization, and never touches the database, storage or production. Each photo goes through the app's upload processing (rotate, fit within 1600 px, JPEG quality 82) once, and the same bytes go to both models (`.data-experiment/inputs/`). Calls run one at a time in a pre-shuffled order (`plan.json`). Before each call, the script stops if spending so far plus that call's worst case would exceed $1.00; failed calls count at their worst case. Nothing is retried automatically beyond the providers' built-in retries. A failed call can be re-run once by hand with `--rerun item:model`, within the cap. Blinded outputs go to `.data-experiment/outputs/itemN-A.md` and `-B.md` in an identical layout; writing style may still give a model away, and scorers should note it if they think it did.
5. Scorers fill in `scoring-sheet.csv` independently, then reconcile.
6. Open `key.json`, apply the criteria above, and write up the result. Include every failure and every disagreement between scorers.

## Pre-run checks (December 5, 2026)

- **Qwen key** (`.env.local`): accepted. A free model-list call returned HTTP 200, and `qwen3-vl-plus` is listed.
- **Anthropic key** (`.env.local`): the first key was rejected (HTTP 401). A replacement was saved on December 5 and accepted (HTTP 200), and `claude-sonnet-5` is listed.
- **First candidate photos** (patio set, corduroy sofa, Brambach piano, Windsor-style chair, Howard Miller clock): rejected. Production already had analyzed items matching several of them (December 3), so scoring wouldn't have been blind.
- **Final items:** one-door reach-in refrigerator, table lamp, round glass-top table with crank base, oak chair, tufted storage bench. One photo each. Facts confirmed by the owner are in `reference-truth.csv`.
- **Dry run** (December 5): inputs prepared and the call order and A/B labels fixed. Worst-case cost for all 10 calls is $0.97, within the $1.00 cap. No calls made.
- **Before the paid run** (December 5): rates re-checked (Claude Sonnet 5: $2 / $10, Anthropic pricing page; `qwen3-vl-plus` Singapore ≤32K: $0.20 / $1.60, Alibaba price list updated December 5, 2026). Automatic retries were disabled for both providers, and every HTTP request was counted. The cap check budgets each call at its worst case: 1 request for Claude, 2 for Qwen because of the provider's built-in fallback when JSON mode is rejected.
- **Paid run** (December 5): items 1, 2, 4 and 5 first. Item 3 was paused because its photo shows framed portrait headshots. The owner confirmed the portraits aren't real people and asked to use the original photo uncropped, so item 3 ran afterwards with the same plan and A/B key. All 10 calls succeeded with 1 HTTP request each, and every response came from the model requested. Total estimated spend: $0.1006.

## Protocol deviations

1. **One scorer instead of at least two** (decided December 5, 2026, after the paid run and before any scoring). Justin Ceccanecchio is the sole scorer, using `scoring-sheet-justin.csv`. The success criteria are unchanged. Consequences:
   - No inter-rater check. Every score reflects one person's judgment, and there's no second reading to catch mistakes or bias.
   - The "inconclusive if scorers disagree" condition can't trigger. The other inconclusive conditions still apply.
   - The scorer is also the item owner who supplied the reference facts. Scoring against facts he wrote is intended, but it means no independent check of those facts.
   - The result is the judgment of one informed reviewer on 5 items: indicative only, not a controlled or statistically significant measure of quality.

2. **Simplified scoring form** (decided December 5, 2026, after the outputs were generated and **before** any scoring or any unblinding). The original rubric proved too complicated for the single reviewer to apply, so answers are collected with a four-question form on the private review page (`.data-experiment/review.html`) and exported as `simplified-scores-justin.csv`. **This is not the original scoring method.** The original rubric, `scoring-sheet.csv` and `scoring-sheet-justin.csv` are kept unchanged and unused (no scores had been entered in them). The success thresholds above are **not** changed.

   **How the simplified questions map to the original measures:**

   | Simplified question (per output) | Answers | Original measure | Mapping |
   |---|---|---|---|
   | 1. Did it identify the item correctly? | Correct / Partly correct / Incorrect | identification (0–2) | Correct = 2, Partly correct = 1, Incorrect = 0. Same meaning, plainer wording. |
   | 2. Did it invent or get any facts wrong? (plus an optional description) | None / Minor issues / Major issues | unsupported_claims_minor / unsupported_claims_serious (counts) | "Major issues" is read as at least one serious claim; "Minor issues" as at least one minor claim and no serious one; "None" as zero of both. **Counts aren't collected**, and this question also covers plain factual errors, so it's broader than "unsupported". |
   | 3. How much editing would it need before approval? | None / Small wording changes / Factual corrections / Full rewrite | edit_level (0–3) | None = 0, Small wording changes = 1, Factual corrections = 2, Full rewrite = 3. Same scale. |
   | 4. Which result would you use? (once per item) | A / B / About the same / Neither | *new* | No original equivalent. Reported separately; it doesn't affect any criterion. |

   **How each original criterion is evaluated now:**
   - **Criterion 1 (identification):** evaluated as written, using the mapping above.
   - **Criterion 2 (no serious claim, at most 2 minor across 5 items):**
     - The "no serious claim" part is evaluated from "Major issues".
     - The "at most 2 minor" part can't be checked exactly, because counts aren't collected. If 3 or more Qwen outputs have "Minor issues", the limit is known to be exceeded. If 2 or fewer do, it's reported as "not determinable" unless the issue descriptions make the count clear.
     - It's never reported as passed on assumption.
   - **Criterion 3 (average edit level):** evaluated as written, using the mapping above.
   - **Criteria 4 and 5 (failures, cost):** unaffected. They come from `run-log.csv`.
   - **The verdict rules** ("supported" / "not supported" / "inconclusive") are unchanged. A criterion that can't be determined makes the overall result **inconclusive**, not supported.

   **Measures no longer assessed:**
   - quantity_correct, as a separate question. A wrong count can still lower question 1 or 2.
   - untested_noted: whether "operation not tested" is stated for electrical or mechanical items.
   - specialist_flag_reasonable. This was already outside every criterion.
   - Separate counts of minor and serious unsupported claims.
   - edit_notes: the specific edits needed. The optional issue description partly replaces this.
