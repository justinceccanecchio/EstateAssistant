# EstateAssistant

**Turn photos of estate-sale items into organized inventory, AI-assisted descriptions, evidence-backed pricing suggestions, and printable price tags.**

EstateAssistant is a *preparation tool* for estate-sale operators — not a marketplace. Operators photograph items, review AI drafts, research comparable prices, approve final prices, and print tags and reports. The AI drafts; the operator decides.

> EstateAssistant provides pricing research and decision support. Final pricing decisions remain with the operator. Pricing suggestions are not professional appraisals.

---

## Contents

- [Quick start (demo mode, no keys needed)](#quick-start)
- [What's in the app](#whats-in-the-app)
- [Architecture](#architecture)
- [Environment variables](#environment-variables)
- [Supabase setup](#supabase-setup)
- [AI configuration](#ai-configuration)
- [Comparable pricing: what works and what doesn't](#comparable-pricing)
- [Testing](#testing)
- [Deploying to Vercel](#deploying-to-vercel)
- [Known limitations](#known-limitations)
- [Adding authentication later](#adding-authentication-later)

---

## Quick start

Requirements: **Node.js 20.9+** (developed on Node 24) and npm.

```bash
npm install
npm run dev
```

Open http://localhost:3000. With no configuration the app runs in **demo mode**:

- Data is stored in a local JSON file (`.data/db.json`) and photos in `.data/photos/`.
- A demo sale ("Maple Street Estate Sale", 8 items) is seeded automatically. Demo photos are illustrations and demo comparables are fixtures. Both are labeled **DEMO** everywhere.
- AI analysis uses the **offline demo analyzer**. It does not look at photos; it builds a clearly labeled placeholder draft from the optional "What is it?" label. Price suggestions are calculated from your comparables with transparent rules.

To get real photo analysis, add `ANTHROPIC_API_KEY` to `.env.local` (see below) and restart.

### Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server on port 3000 |
| `npm run build` / `npm start` | Production build / server |
| `npm run lint` | ESLint |
| `npm run typecheck` | Generate Next route types, then `tsc --noEmit` |
| `npm test` | Unit + integration tests (Vitest) |
| `npm run test:e2e` | End-to-end tests (Playwright; builds the app, uses mock AI) |
| `npm run db:seed` | Seed the demo sale into the configured backend (Supabase or local) |
| `npm run demo:images` | Regenerate demo illustrations in `public/demo` |

First-time Playwright setup: `npx playwright install chromium`.

---

## What's in the app

| Route | Purpose |
| --- | --- |
| `/` | Public landing page |
| `/dashboard` | Sales, with items / needs review / approved / approved value |
| `/sales/new` | Create a sale (only the name is required) |
| `/sales/[saleId]` | Sale workspace: grid/list inventory, filter, search, sort, sale metrics |
| `/sales/[saleId]/items/new` | **Capture**: multi-photo upload, then "Analyze & add next item" (rapid capture) |
| `/sales/[saleId]/items/[itemId]` | **Item review**: photos · item info (AI draft vs. edited) · pricing & evidence · approval |
| `/sales/[saleId]/review` | **Batch review**: one item at a time, keyboard shortcuts (A approve, ←/→ move, P price, E edit) |
| `/sales/[saleId]/tags` | Printable tags (4 or 8 per letter page, optional QR code and sale name). Approved prices only |
| `/sales/[saleId]/export` | CSV, PDF inventory report, pricing evidence report |
| `/sales/[saleId]/report` | Printable inventory report (`?type=evidence` for the internal pricing evidence report) |
| `/settings` | Integration status, connection tests, failure simulation |

### Core workflow

1. **Create a sale.**
2. **Add an item.** The item is saved the moment you pick the first photo, so photos are never orphaned. Upload several photos (drag and drop, file picker, or phone camera), reorder them, choose the primary photo, and delete any you don't want.
3. **Analyze.** Analysis runs in the background (`after()`), so you can start the next item right away. The item goes `Draft → Analyzing → Needs Review / Ready to Approve`, or `Analysis Failed` with a Retry button.
4. **Review the draft.** Every AI field is editable and marked "AI draft" until you edit it or click **Accept Draft**. Brand, model and material show whether they were *observed in photos* or *inferred*.
5. **Add comparables.** Enter them manually (always available), use eBay search if configured, or open the suggested research links in your browser.
6. **Get a price suggestion.** You get a range, a tag price, an evidence grade, a plain-language rationale, and warnings.
7. **Approve.** Set the tag price and approve. The AI suggestion and your price are both kept.
8. **Print tags, export CSV, and print or download the report.**

---

## Architecture

- **Next.js 16 (App Router) + TypeScript + Tailwind CSS 4.** Server components read data; client components call JSON route handlers under `/api` and then `router.refresh()`.
- **Zod** validates every request body and every AI response.
- **No privileged logic in the browser.** Service-role keys and AI keys are only read in server modules (guarded by `import "server-only"`).

```
src/
  config/brand.ts            ← product name, tagline, disclaimers (rebrand here + CSS tokens in globals.css)
  lib/
    types.ts, schemas.ts     ← domain types + Zod schemas (AI output, pricing, requests)
    status.ts                ← item status machine
    auth/context.ts          ← current workspace (single demo workspace; auth hook point)
    db/
      repository.ts          ← Repository interface (the persistence boundary)
      supabase.ts            ← Supabase implementation (service role, server only)
      local.ts               ← JSON-file implementation (demo mode, atomic writes)
      seed.ts                ← demo sale (via the Repository interface; works for both)
    storage/                 ← photo storage: Supabase Storage (private bucket) or local disk
    ai/
      provider.ts            ← AiProvider interface, error codes, cost estimates
      anthropic.ts           ← Claude vision + structured outputs
      mock.ts                ← deterministic offline provider (tests / no key)
      prompts.ts, normalize.ts
    comps/
      providers/manual.ts    ← manual entry (always works)
      providers/ebay.ts      ← official eBay Browse API (active listings → asking prices)
      providers/webSearch.ts ← optional Tavily/Serper leads (never auto-used)
      providers/futureMarketplace.ts ← documented placeholder (e.g. Facebook Marketplace)
      searchLinks.ts         ← research links opened in the operator's own browser
    pricing/engine.ts        ← evidence grading, rules engine, AI guardrails, warnings
    services/items.ts        ← orchestration: create, edit+revisions, analyze, comps, price, approve
    services/photos.ts       ← upload validation + normalization (sharp)
    csv.ts, tags.ts, stats.ts, pdf/inventory-report.tsx
  app/(app)/…                ← operator pages;  app/api/… ← route handlers
supabase/migrations/         ← SQL schema
tests/unit, tests/e2e        ← Vitest + Playwright
```

### Data model

Tables (see `supabase/migrations/20260928000000_init.sql`):

| Table | Purpose |
| --- | --- |
| `workspaces` | Owner of all data (single demo workspace today); settings |
| `sales` | Sale info, status, `next_item_number` counter |
| `items` | One sellable lot (single object or a group). Readable `item_number` per sale; unique `client_request_id` for idempotent creation. AI draft snapshot (`ai_draft`), field provenance (`field_sources`, `field_basis`), suggestion fields, approved fields, `ai_price_at_approval`, `price_changed_by_operator`, `edit_count`, timestamps |
| `item_photos` | Many photos per item, ordered by `position`; the first is primary |
| `comparables` | Comparable records with an explicit `price_type` (`asking` / `sold` / `unknown`), source type (`manual` / `ebay` / `web_search` / `demo_fixture`), retrieval method, shipping and buyer's premium kept separate, `included` (operator selection) |
| `ai_analysis_runs` | Each vision analysis: provider, model, prompt version, input summary, structured output, latency, tokens, estimated cost, error code |
| `pricing_runs` | Each price recommendation: provider, comparable ids considered, guarded output, AI error if the rules fallback was used |
| `item_revisions` | Field-level history (`old_value`, `new_value`, source `ai` / `operator`). Nothing is overwritten silently |
| `activity_log` | Human-readable history ("Operator changed price from $60 to $50", "Price tags printed") |
| `exports` | CSV / PDF / print events |

**Reliability rules.** Item creation is idempotent: a repeated `client_request_id` returns the same item via the atomic `create_item()` SQL function. Every analysis ends in a reviewable draft or an explicit `error` state. A retry updates the same item. An in-flight analysis can't be started twice, and runs stuck for more than 3 minutes can be retried. A superseded run's result is discarded. Re-analysis never overwrites fields the operator has edited.

**AI-vs-operator records.** The AI title and description live in `items.ai_draft` and `ai_analysis_runs.output`; the final values live in the item. The AI price lives in `pricing_runs` and `ai_price_at_approval`; the final price is `approved_price`. Timestamps (`ai_completed_at`, `approved_at`) and `edit_count` support later evaluation.

---

## Environment variables

Copy `.env.example` to `.env.local`. Every variable is optional.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Enable Supabase. Without them the app uses local demo storage. The service-role key is only used server-side |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Not used yet; reserved for adding Supabase Auth |
| `ANTHROPIC_API_KEY` | Enables Claude vision analysis and AI pricing |
| `ANTHROPIC_MODEL` | Default `claude-opus-5` |
| `ANTHROPIC_EFFORT` | `low` / `medium` (default) / `high` |
| `AI_PROVIDER` | Force `anthropic` or `mock` |
| `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET` | eBay Browse API (application token) |
| `EBAY_ENVIRONMENT`, `EBAY_MARKETPLACE_ID` | `production` / `sandbox`; default `EBAY_US` |
| `SEARCH_PROVIDER`, `SEARCH_API_KEY` | Optional web search: `tavily` or `serper` |
| `APP_URL` | Base URL used in tag QR codes |
| `DATA_DIR`, `DEMO_SEED` | Local demo storage location; auto-seed toggle |

---

## Supabase setup

1. Create a Supabase project.
2. Run the migration: paste `supabase/migrations/20260928000000_init.sql` into the SQL editor, or with the Supabase CLI run `supabase link` then `supabase db push`. This creates the tables, the `create_item()` function, `updated_at` triggers, RLS (enabled, with no public policies), and a **private** `item-photos` storage bucket.
3. Set `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `.env.local`.
4. Optional: seed the demo sale with `npm run db:seed`, or click **Load demo sale** on the empty dashboard.
5. Open **Settings** and use **Test connection** to confirm.

Photos are served through `/api/photos/[id]` after an ownership check, so the bucket never needs to be public.

---

## AI configuration

Set `ANTHROPIC_API_KEY`. The provider (`src/lib/ai/anthropic.ts`) makes two calls:

- **Item analysis.** Up to 8 photos of one item are sent together with the operator's optional label and notes. The response is constrained with **structured outputs** (a JSON schema generated from Zod), then validated and normalized. The prompt requires the model to separate *observed*, *inferred* and *unknown*; to return `null` rather than guess; never to claim functionality from photos; and to flag specialist review for art, jewelry, uncertain antiques and similar items.
- **Pricing.** Only runs when there is at least one usable comparable. The model sees only the comparables you have (referenced as `C1`, `C2`… and mapped back to real IDs), with asking and sold clearly labeled, and shipping and buyer's premium listed separately. Its output then passes **deterministic guardrails** (`pricing/engine.ts`):
  - Invented comparable IDs are dropped.
  - "Strong" evidence requires at least two relevant sold comparables.
  - Asking-only evidence is capped at "moderate", and demo-only evidence at "weak".
  - Price order is repaired; an abstention clears all prices.
  - With zero usable comparables the result is always *insufficient*, and the AI is never called.

If AI pricing fails, the transparent rules engine is used and labeled as such. Requests use adaptive thinking and the server-side refusal fallback (`fallbacks: "default"`). Friendly messages are shown for bad keys, quota or rate limits, timeouts, outages, malformed output and refusals. Every run is recorded with model, latency, tokens and estimated cost.

**Confidence display.** The app shows evidence grades (Strong / Moderate / Weak / Insufficient) and specific warnings ("No verified sold prices found", "Condition could not be confirmed"). It never shows numeric confidence percentages.

**Testing failure handling.** Settings → Testing tools → **Fail next analysis** makes the next analysis fail on purpose. The item and photos stay saved, the item shows "Analysis failed", and Retry updates the same record.

---

## Comparable pricing

**The limitation, stated plainly:** there is no legitimate, freely available API for *sold* prices across marketplaces. This prototype does not scrape, bypass logins or CAPTCHAs, or work around platform terms.

| Source | Status | Data |
| --- | --- | --- |
| **Manual entry** | ✅ Fully working, always available | Operator-entered asking or sold prices, URL, date, location, condition, shipping, notes |
| **eBay Browse API** | Implemented against the official API, but **not verified end-to-end** in this build (no credentials were available) | **Active listings only**, so every result is stored and shown as an **asking price**. Sold prices need eBay's Marketplace Insights API, which is restricted to approved partners and not used |
| **Web search (Tavily / Serper)** | Implemented, optional, **not verified end-to-end** (no key) | Research **leads** only. The price type is `unknown`, and a lead is excluded from pricing until the operator confirms the price and marks it asking or sold |
| **Facebook Marketplace** | Manual comparable source | No public API. Paste the listing URL and price with Add Comparable |
| **Research links** | ✅ Working | eBay sold, eBay active, Marketplace and Google searches for the AI's suggested search terms, opened in your own browser |

Asking and sold prices are never mixed. Each comparable carries a badge; the rules engine discounts asking prices; warnings appear when no sold prices exist; and CSV and reports label every comparable ASKING or SOLD.

To add a new source, implement `ComparableProvider` in `src/lib/comps/providers/`, label `price_type` honestly, and register it in `src/lib/comps/index.ts`.

---

## Testing

```bash
npm test          # 51 unit/integration tests
npm run test:e2e  # 6 Playwright tests (desktop + mobile)
```

- **Unit / integration (Vitest).** Covers AI output validation and normalization, pricing schema and guardrails, asking-vs-sold handling, evidence grading, status transitions, CSV escaping and formula-injection protection, tag logic, and sale stats. Service tests run against the real local repository and photo pipeline: idempotent creation, failure then retry without duplicates, operator edits surviving re-analysis, abstention with zero comparables, and approval that keeps both prices. The Anthropic provider is tested against a **local fake API server**, which checks request shape, structured-output parsing, reference mapping and error mapping.
- **End-to-end (Playwright).** Runs against a production build with `AI_PROVIDER=mock` and an isolated data directory. No paid APIs are called. It covers the full completion workflow (3 photos → draft → 2 manual comparables → recommendation → price override → approve → refresh → tags → CSV → report/PDF), failure and retry, uncertain pricing, rapid capture plus keyboard batch review, the demo seed, and a phone-sized flow. Every test fails on any browser console error.

---

## Deploying to Vercel

1. Import the repository in Vercel. The framework is detected as Next.js.
2. Set the environment variables, including Supabase: **local demo storage is not persistent on Vercel**. It falls back to `/tmp`, which is wiped between invocations.
3. Deploy. Analysis runs after the response via `after()` (Vercel `waitUntil`), with `maxDuration = 300` on the analyze route. Your plan must allow that duration, or lower `ANTHROPIC_EFFORT`.
4. Set `APP_URL` to the deployed URL so tag QR codes point to the right place.

---

## Known limitations

- **No accounts yet.** It is a single-operator prototype, and everything belongs to one demo workspace.
- **Local demo mode** is single-machine and single-process. Use Supabase for anything real.
- **eBay and web search** are implemented but were not tested against live credentials in this build. eBay provides asking prices only.
- **Without an API key,** the offline analyzer doesn't recognize anything in photos (it's labeled as such).
- **HEIC from iPhone:** Safari converts to JPEG on upload. Raw HEIC files may be rejected with instructions.
- **Background analysis** depends on the server process (or Vercel `waitUntil`) staying alive. If a run is interrupted, the item stays "Analyzing" until it is considered stale (3 minutes), then Retry works. A durable queue is recommended next.
- **Dollars only** (USD formatting).

---

## Adding authentication later

The code is already structured for it:

1. `src/lib/auth/context.ts` → `getRequestContext()` is the single place that decides the current workspace. Replace the constant with a Supabase Auth session lookup plus a workspace membership query.
2. Every repository call and ownership check already takes `workspace_id` (`loadSale`, `loadItem`, and the photo route).
3. Add the `workspace_members` table and RLS policies sketched at the bottom of the migration. Switch reads to a per-user Supabase client where appropriate, keeping privileged writes on the server.
4. Add `proxy.ts` (Next 16's replacement for middleware) to redirect signed-out users away from `/dashboard` and `/sales/*`.
