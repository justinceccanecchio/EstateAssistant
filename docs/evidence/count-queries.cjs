/**
 * Read-only production count queries behind docs/evidence/2026-12-05-findings.md.
 *
 * Prints aggregate counts only: no IDs, names, emails, titles, photos or prices.
 * The connection is opened read-only (default_transaction_read_only=on), so these
 * queries can't change data. They make no AI, eBay or Stripe calls.
 *
 * Usage (requires the `pg` package; the connection string is never stored here):
 *   SUPABASE_DB_URL=... node docs/evidence/count-queries.cjs
 */
const { Client } = require("pg");

if (!process.env.SUPABASE_DB_URL) {
  console.error("Set SUPABASE_DB_URL in the environment first.");
  process.exit(1);
}

const client = new Client({
  connectionString: process.env.SUPABASE_DB_URL,
  ssl: { rejectUnauthorized: false },
  options: "-c default_transaction_read_only=on",
});

const QUERIES = {
  // Items: all real (non-demo) items, and those with saved search terms (i.e. analyzed).
  items: `select count(*) items,
                 count(*) filter (where jsonb_typeof(search_terms)='array' and jsonb_array_length(search_terms)>0) with_search_terms
          from items where not is_demo`,

  // Analysis runs: one AI vision call each.
  analysisRuns: `select r.operation, r.provider, r.model, r.prompt_version, r.status,
                        count(*) runs, count(distinct r.item_id) items,
                        min(r.started_at) first, max(r.started_at) last,
                        sum(r.input_tokens) input_tokens, sum(r.output_tokens) output_tokens,
                        round(avg(r.latency_ms)) mean_latency_ms,
                        round(avg((r.input_summary->>'photo_count')::int)::numeric, 2) mean_photos,
                        count(r.estimated_cost_usd) runs_with_cost
                 from ai_analysis_runs r join items i on i.id = r.item_id
                 where not i.is_demo
                 group by 1,2,3,4,5`,
  analysisRunsPerItem: `select n runs_per_item, count(*) items
                        from (select item_id, count(*) n from ai_analysis_runs group by 1) t
                        group by 1 order by 1`,

  // Searches: each comparable search that saved listings logs one "comparables_found" event.
  searchEvents: `select count(*) events, count(distinct item_id) items, min(created_at) first, max(created_at) last
                 from activity_log where type = 'comparables_found'`,

  // Saved listing records: one row per stored eBay listing (duplicates per item are skipped on save).
  ebayListings: `select count(*) listings, count(distinct item_id) items,
                        count(*) filter (where included) selected_for_pricing,
                        min(created_at) first, max(created_at) last
                 from comparables where source_type = 'ebay'`,
  ebayListingsPerItem: `select n listings_per_item, count(*) items
                        from (select item_id, count(*) n from comparables where source_type='ebay' group by 1) t
                        group by 1 order by 1`,
  // Separate save batches (to the second) per item: a proxy for how many searches saved listings.
  ebaySaveBatchesPerItem: `select b batches, count(*) items, sum(n) listings
                           from (select item_id, count(distinct date_trunc('second', created_at)) b, count(*) n
                                 from comparables where source_type='ebay' group by 1) t
                           group by 1 order by 1`,

  // Pricing runs: each price suggestion. ai_estimate = no AI call; rules = no AI call; qwen = AI pricing call.
  pricingRuns: `select provider, status, count(*) runs, count(distinct item_id) items,
                       min(created_at) first, max(created_at) last,
                       sum(input_tokens) input_tokens, sum(output_tokens) output_tokens
                from pricing_runs group by 1,2`,
  pricingRunsPerItem: `select n runs_per_item, count(*) items
                       from (select item_id, count(*) n from pricing_runs group by 1) t
                       group by 1 order by 1`,
  pricingCoverage: `select (select count(distinct item_id) from pricing_runs) items_with_pricing,
                           (select count(distinct p.item_id) from pricing_runs p
                             where not exists (select 1 from ai_analysis_runs r where r.item_id = p.item_id)) pricing_without_analysis,
                           (select count(distinct r.item_id) from ai_analysis_runs r
                             where not exists (select 1 from pricing_runs p where p.item_id = r.item_id)) analysis_without_pricing,
                           (select (select item_id from pricing_runs where provider='qwen' limit 1)
                                 = (select item_id from comparables where included and source_type='ebay' limit 1)) ai_pricing_on_selected_item`,
  activityByType: `select type, count(*) events, count(distinct item_id) items from activity_log
                   where type in ('comparables_found','comparable_selection','pricing_generated','price_overridden')
                   group by 1 order by 1`,
  searchTermsPerAnalyzedItem: `select round(avg(jsonb_array_length(search_terms)), 2) mean,
                                      min(jsonb_array_length(search_terms)), max(jsonb_array_length(search_terms))
                               from items where not is_demo and jsonb_typeof(search_terms)='array'
                                 and jsonb_array_length(search_terms) > 0`,
};

// Word-level checks computed in memory; only totals are printed.
const words = (s) =>
  new Set(String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/)
    .filter((w) => w.length > 2 && !["the", "and", "with", "for", "vintage"].includes(w)));
const firstTerm = (terms) => (Array.isArray(terms) ? terms.find((t) => t && t.trim()) || "" : "").trim();
const known = (s) => s && String(s).trim() && !/unknown/i.test(s);

async function queryCoverage() {
  // Share of the search query's words (the first search term, as sent to eBay) found in each listing title.
  const rows = (await client.query(
    `select c.title, i.search_terms from comparables c join items i on i.id = c.item_id
     where c.source_type = 'ebay' and not i.is_demo`)).rows;
  let scored = 0, sum = 0, all = 0, none = 0;
  for (const r of rows) {
    const q = words(firstTerm(r.search_terms));
    if (!q.size) continue;
    const t = words(r.title);
    let hit = 0;
    for (const w of q) if (t.has(w)) hit++;
    scored++; sum += hit / q.size;
    if (hit === q.size) all++;
    if (hit === 0) none++;
  }
  return { listings_scored: scored, mean_share_of_query_words_in_title: +(sum / scored).toFixed(2), all_query_words: all, no_query_words: none };
}

async function brandModelInQuery() {
  const rows = (await client.query(
    `select brand, model, search_terms from items
     where not is_demo and jsonb_typeof(search_terms)='array' and jsonb_array_length(search_terms) > 0`)).rows;
  const out = { analyzed_items: rows.length, with_brand: 0, first_term_has_brand: 0, with_model: 0, first_term_has_model: 0 };
  const queryWords = [];
  for (const r of rows) {
    const f = firstTerm(r.search_terms).toLowerCase();
    queryWords.push(f.split(/\s+/).filter(Boolean).length);
    if (known(r.brand)) { out.with_brand++; if (f.includes(r.brand.toLowerCase().split(/\s+/)[0])) out.first_term_has_brand++; }
    if (known(r.model)) { out.with_model++; if (f.includes(r.model.toLowerCase())) out.first_term_has_model++; }
  }
  out.mean_words_in_query = +(queryWords.reduce((a, b) => a + b, 0) / queryWords.length).toFixed(2);
  return out;
}

(async () => {
  await client.connect();
  const out = {};
  for (const [name, sql] of Object.entries(QUERIES)) out[name] = (await client.query(sql)).rows;
  out.queryWordCoverage = await queryCoverage();
  out.brandModelInQuery = await brandModelInQuery();
  console.log(JSON.stringify(out, null, 1));
  await client.end();
})().catch((e) => {
  console.error("Query failed:", e.message);
  process.exit(1);
});
