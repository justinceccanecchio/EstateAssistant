# Evidence

Records behind the final handoff, "Experiments, failures, and fixes". Everything here is aggregate data, code or scores: no credentials, customer records, customer photos or personal emails.

| File | What it is |
|---|---|
| [`2026-12-05-findings.md`](2026-12-05-findings.md) | Production evidence summary (October 20 – December 3, 2026): counting units, how the eBay search works and what production shows, earlier cost estimates from unmatched workloads |
| [`2026-12-05-production-counts.json`](2026-12-05-production-counts.json) | Aggregate output of the read-only count queries, captured December 5, 2026 |
| [`count-queries.cjs`](count-queries.cjs) | The read-only count queries. The connection string comes from `SUPABASE_DB_URL` and is never stored |
| [`experiment-2026-12/protocol.md`](experiment-2026-12/protocol.md) | Claude vs. Qwen follow-up: question, design, pre-registered success criteria, budget, pre-run checks and deviations |
| [`experiment-2026-12/results.md`](experiment-2026-12/results.md) | Unblinded results, criteria evaluation, verdict (**inconclusive**) and limitations |
| [`experiment-2026-12/run-comparison.ts`](experiment-2026-12/run-comparison.ts) | The script that ran the experiment (budget cap, no retries, blinding) |
| [`experiment-2026-12/run-log.csv`](experiment-2026-12/run-log.csv) | One row per paid call: timing, tokens, estimated cost, status, attempts |
| [`experiment-2026-12/reference-truth.csv`](experiment-2026-12/reference-truth.csv) | Owner-confirmed facts about the five items |
| [`experiment-2026-12/simplified-scores-justin.csv`](experiment-2026-12/simplified-scores-justin.csv) | The reviewer's blinded scores for all ten outputs, as exported (labeled A/B; `results.md` maps A/B to models) |
| [`experiment-2026-12/scoring-sheet.csv`](experiment-2026-12/scoring-sheet.csv), [`scoring-sheet-justin.csv`](experiment-2026-12/scoring-sheet-justin.csv) | The original scoring rubric templates, kept unchanged and unused (see deviation 2 in `protocol.md`) |

**Kept private, not in the repository:** the five item photos and processed inputs, the raw model responses, the blinded output pages, the A/B key file, the private review page, the local development database and production backups (all under Git-ignored `.data*` folders).

**Reproducing:** `count-queries.cjs` needs read access to the production database. `run-comparison.ts` needs the photos, which aren't published, plus Anthropic and Qwen keys; it makes paid calls.
