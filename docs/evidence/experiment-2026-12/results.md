# Results: Qwen vs. Claude item descriptions (follow-up experiment)

Run December 5, 2026. Scored blind by one reviewer (Justin Ceccanecchio) with the simplified form. Models revealed only after all five items were scored and exported. Design, deviations and criteria: `protocol.md`. Raw data: `simplified-scores-justin.csv` (the scores), `run-log.csv` (measurements) and `.data-experiment/key.json` (private A/B key).

**Models:** Claude Sonnet 5 (`claude-sonnet-5`, the model used before the switch) vs. Qwen (`qwen3-vl-plus`, used in production now). Each model analyzed 5 items, 1 photo per item, with identical photo files and identical instruction text.

## Scores after unblinding

| Item | A / B | Claude: identified · facts · editing | Qwen: identified · facts · editing | Reviewer would use |
|---|---|---|---|---|
| 1 Refrigerator | A = Claude, B = Qwen | Correct · None · None | Correct · None · None | Claude |
| 2 Table lamp | A = Claude, B = Qwen | Correct · **Minor issues** · **Factual corrections** | Correct · None · None | Qwen |
| 3 Round table | A = Qwen, B = Claude | Correct · None · None | Correct · None · None | Qwen |
| 4 Oak chair | A = Qwen, B = Claude | Correct · None · None | Correct · None · None | Claude |
| 5 Storage bench | A = Qwen, B = Claude | **Partly correct** · **Minor issues** · **Factual corrections** | **Partly correct** · **Minor issues** · **Factual corrections** | About the same |

Item 5's issue description was the same for both: "Storage compartment, poor picture angle." No other issues were described.

## Summary

| | Claude Sonnet 5 | Qwen `qwen3-vl-plus` |
|---|---|---|
| Identified correctly | 4 of 5 (1 partly) | 4 of 5 (1 partly) |
| Invented or wrong facts | Minor on 2 items, major on none | Minor on 1 item, major on none |
| Editing needed | None on 3, factual corrections on 2 (average 0.8 on the 0–3 scale) | None on 4, factual corrections on 1 (average 0.4) |
| Reviewer would use | 2 items | 2 items (plus 1 "about the same") |
| Successful responses | 5 of 5, 1 request each, no retries | 5 of 5, 1 request each, no retries |
| Response time (mean, range) | 8.8 s (7.0–10.4) | 12.5 s (11.3–13.8) |
| Tokens per item (mean in / out) | 5,911 / 677 | 3,353 / 530 |
| **Estimated** cost per item | $0.0186 | $0.0015 |
| **Estimated** cost per 1,000 items | ≈ $18.60 | ≈ $1.52 |
| Estimated total for this experiment | $0.0930 | $0.0076 |

**Cost** is an estimate at list prices (Claude Sonnet 5: $2 / $10 per million tokens; Qwen Singapore, up to 32K tokens: $0.20 / $1.60), checked December 5, 2026. It isn't an invoice. On this workload Qwen's estimated cost is about one-twelfth of Claude's. Claude's output tokens include its thinking tokens.

**Speed:** Claude was about 30% faster per item. Calls ran one at a time, in a shuffled order.

## Pre-registered criteria (thresholds unchanged)

| Criterion | Result |
|---|---|
| 1. Qwen identification correct on ≥ 4 of 5, and Claude better on ≤ 1 item | **Met.** Qwen was correct on 4 and partly correct on 1. Claude did better on no item. |
| 2. No serious claim from Qwen, and ≤ 2 minor across 5 items | **Partly determinable.** No major issues (met). Minor: 1 item marked "Minor issues", but the number of minor issues isn't recorded, so "≤ 2 minor" is **not determinable** as scored. |
| 3. Qwen average edit level ≤ 1.5, and ≤ 0.5 worse than Claude | **Met.** Qwen 0.4, Claude 0.8. |
| 4. No Qwen failures | **Met.** 0 failures. |
| 5. Qwen cheaper per item | **Met.** About $0.0015 vs. $0.0186 (estimated). |

**Verdict under the documented rules: inconclusive.** Criterion 2 can't be fully determined, and the protocol says an undeterminable criterion makes the result inconclusive rather than supported. Everything that could be determined pointed the same way: Qwen did as well as Claude on identification, invented or wrong facts, and editing needed, at an estimated one-twelfth of the cost.

If the reviewer confirms how many distinct minor issues Qwen's item 5 output had, criterion 2 becomes determinable. If it was 2 or fewer, the verdict would be "supported". The answer must come from the reviewer; it must not be inferred.

## Limitations

- **Small sample:** 5 items and 1 photo each. Indicative only, not statistically significant.
- **One scorer instead of two** (deviation 1). There's no inter-rater check, and the scorer also supplied the reference facts.
- **Simplified scoring form instead of the original rubric** (deviation 2). It was adopted before scoring and before unblinding. Claim counts, a separate quantity check, "operation not tested" checks, the specialist flag and specific edit notes weren't assessed.
- **Format enforcement differs by provider**, as in production: Claude uses a strict schema with thinking at medium effort; Qwen uses JSON mode with the schema written into the instructions. This compares the product as users get it, not the two models under identical settings.
- **Blinding:** the outputs were shown in an identical layout, but writing style may still have hinted at which model wrote which.
- **Prices:** price estimates were recorded but not scored, since there are no verified reference prices.
- **Cost is estimated** from token counts and list prices. Qwen's free quota wasn't applied.
