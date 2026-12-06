# EstateAssistant

**Upload your item photos. Get organized descriptions and suggested estate-sale prices.**

A service for estate-sale businesses: **Start a project → upload photos → review AI descriptions and suggested prices → save or export.**

**Live app:** https://www.estateassistant.xyz (Vercel + Supabase). **Evidence, experiments and production counts:** [`docs/evidence/`](docs/evidence/).

- **Projects:** create one with just a name; everything else is optional. Each business's projects, photos and results are private to its team.
- **Uploads:** choose many photos, a whole folder (subfolders become suggested items), drag and drop on desktop, or take photos / pick from the library on a phone. Several photos can belong to one item; you check and edit the grouping (combine or split) before anything is analyzed. Uploads show progress, skip non-photos with a note, and failed files retry individually without losing the rest.
- **AI results:** **Analyze items** runs a vision model on each item's photos (Qwen `qwen3-vl-plus` in production; Anthropic Claude is also supported): an editable name and description, identifying details, a suggested price or range with a short explanation and its uncertainty, and comparable evidence only when it genuinely exists. With no comparables, the price is labeled as an **AI estimate — not based on comparable sales**; nothing is invented. Results save as they finish; failed items retry on their own.
- **Review and use:** a results view with photo, name, price and status; open an item to see all its photos, edit, and approve your final price (AI suggestions and approved prices are always shown separately). Export CSV/PDF and print tags.
- **Pricing:** each business's first 100 analyzed items are free; after that it chooses **$0.10 per analyzed item** or **$99/month unlimited**. Charging only happens when `BILLING_ENABLED=true` (off by default in the code). See [Pricing and usage](#pricing-and-usage) for what was checked on the live site and when. While billing is off, a daily safeguard (`ANALYSIS_DAILY_LIMIT`, default 3,000 analyses per business per 24 hours) protects against runaway use.
- **Also included** (reachable from a project's "More" menu): estimates and client reports, sale-day selling, and settlement.

## Contents

- [Quick start (demo mode, no keys needed)](#quick-start)
- [Feature status: demo vs. implemented vs. verified](#feature-status)
- [What's in the app](#whats-in-the-app)
- [Saving, editing and reliability](#saving-editing-and-reliability)
- [Architecture](#architecture)
- [Environment variables](#environment-variables)
- [Supabase setup](#supabase-setup)
- [AI configuration](#ai-configuration)
- [Comparable pricing: what works and what doesn't](#comparable-pricing)
- [Pricing and usage](#pricing-and-usage)
- [Platform admin dashboard](#platform-admin-dashboard)
- [Accounts and data isolation](#accounts-and-data-isolation)
- [Testing](#testing)
- [Deploying to Vercel](#deploying-to-vercel)
- [Known limitations](#known-limitations)
- [Evidence and experiments](#evidence-and-experiments)

---

## Quick start

Requirements: **Node.js 20.9+** and npm.

```bash
npm install
npm run dev
```

Open http://localhost:3000 (or double-click `Open EstateAssistant.command`). Choose **Start a project**, create an account, and upload photos.

- **Real AI analysis needs an AI key.** Put `ANTHROPIC_API_KEY=...`, or `QWEN_API_KEY=...` with `AI_PROVIDER=qwen`, in `.env.local` and restart. Without it you can upload and organize photos, and **Analyze** explains that AI isn't set up. It never falls back to placeholder results.
- Without Supabase settings, data is stored on this computer in `.data/` (**local mode**). That's real data; use Supabase for a hosted deployment.
- For development and automated tests only: `AI_PROVIDER=mock` enables an offline test analyzer (its results are labeled as placeholders), and `DEMO_SEED=true` with `ENABLE_DEMO_COMPANY=true` seeds a sample company with a one-click sign-in. Neither is on by default or linked from the customer experience.

### Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server on port 3000 |
| `npm run build` / `npm start` | Production build / server |
| `npm run lint` | ESLint |
| `npm run typecheck` | Generate Next route types, then `tsc --noEmit` |
| `npm test` | Unit + integration tests (Vitest) |
| `npm run test:e2e` | End-to-end tests (Playwright; builds the app, uses mock AI) |
| `npm run db:seed` | Seed the sample company (development/testing only) |
| `npm run admin -- list \| grant EMAIL \| revoke EMAIL` | Manage platform-admin access (audited) |
| `npm run demo:images` | Regenerate demo illustrations in `public/demo` |

First-time Playwright setup: `npx playwright install chromium`.

---

## Feature status

Dates say when something was checked. **"Checked December 5, 2026"** means it was checked while preparing the final submission. Other dates are earlier checks that were **not** repeated then.

| Feature | Status |
| --- | --- |
| Sales, capture, multi-photo items, autosave, review, approval, tags, CSV, PDF/print reports | ✅ Implemented and covered by automated browser tests (local demo storage + mock AI) |
| Local demo storage (`.data/`) | ✅ Implemented and tested |
| Anthropic Claude vision + AI pricing | ✅ Supported, but **not used in production**. Live API used locally (10 analyses, September 30, 2026) and in a controlled experiment (5 analyses, all succeeded, December 5, 2026; see [`docs/evidence/`](docs/evidence/)). Request/response handling also tested against a local fake API server |
| Qwen vision (Alibaba Cloud Model Studio) | ✅ **The production AI provider.** All 63 production analyses from October 20 to December 3, 2026 used `qwen3-vl-plus` and succeeded (read-only database count, December 5, 2026). 5 more succeeded in the December 5 experiment. Error handling tested against a local fake API server |
| Supabase database + storage | ✅ All eight migrations applied to the live project (latest: `20261110000000_google_sign_in.sql`, December 1, 2026, after a verified backup) |
| eBay Browse API (active listings → asking-price candidates) | ✅ Live searches working in production: 64 searches saved 511 listings for 63 items, October 20 – December 3, 2026 (count December 5). **Relevance is weak:** only 1 of 511 listings was selected for pricing. See [Comparable pricing](#comparable-pricing) |
| Web search leads (Tavily / Serper) | ⚠️ Implemented, **not verified live** (no key) |
| Facebook Marketplace | Manual entry only (no public API) |
| Demo sale ("Maple Street") | Demo data: illustrations and fixture comparables, labeled everywhere |
| Companies, roles, invites, sessions, org isolation | ✅ Implemented; covered by unit tests and Playwright (local storage) |
| Bulk import, analysis queue, bulk actions, paging, CSV import | ✅ Implemented; import → analyze → bulk approve covered by Playwright |
| Estimates, client report + PDF, walkthrough, history-learned assumptions | ✅ Implemented; math unit-tested, report/PDF covered by Playwright |
| Sale-day selling, holds, voids, leftovers, settlement PDF/CSV | ✅ Implemented; unit-tested and covered by Playwright |
| Stripe checkout, plan switching, portal, webhooks, usage meter | ✅ Tested end to end in a Stripe sandbox. On December 1, 2026 the live Plan & usage page offered both plans, and no production subscription existed. **Not re-checked December 5** |
| Email (Resend) for invites, magic links, confirmation and password reset | ✅ Live delivery verified (Resend test sender; a verified domain is needed to email anyone else) |
| Supabase migrations (eight, in `supabase/migrations/`) | All applied to the live project (December 1, 2026) |
| Photo formats: JPEG, PNG, iPhone HEIC | ✅ JPEG and PNG are saved as stripped JPEGs. HEIC is converted to JPEG in the browser when the browser can decode it (Safari and iOS, at any file size); otherwise the server answers with a clear 400 asking for JPEG or PNG instead of a generic 500 (`fd59a9f`). Covered by unit tests and a Chromium Playwright test. **Not verified:** real Safari/iPhone conversion on the live site |
| Continue with Google | ✅ Live since `cb154ea`. Verified manually on production (December 1, 2026): with a Google account on the test-user list, connected Google to an existing account with its password, signed back in through Google with no password prompt, and email/password sign-in still worked afterwards; with a Google account **not** on the test-user list, a new customer signed up through Google and set up a new company. **Not yet verified live:** platform-admin sign-in through Google (covered by automated tests against a stand-in Google) |

---

## What's in the app

| Route | Purpose |
| --- | --- |
| `/` | Logo and name with four options: How it works, Pricing, Book a demo, Demo company |
| `/demo`, `/pricing`, `/contact`, `/demo-company` | Illustrated walkthrough, plans, demo requests, entry to the separate sample company |
| `/signup`, `/signin`, `/magic`, `/invite/[token]` | Company sign-up (first 100 analyzed items free), password or magic-link sign-in, accept an invite |
| `/team`, `/admin` | Members and invites; the private platform-admin dashboard (verified platform admins only) |
| `/sales/[saleId]/import` | Bulk photo import (time grouping, merge/split, resilient uploads) and CSV import |
| `/sales/[saleId]/estimate`, `/estimate/report` | Sale estimate with editable assumptions and walkthrough guesses; client report (print/PDF) |
| `/sales/[saleId]/sell` | Phone-first sale-day selling: tag lookup, mark sold, holds, voids, live totals |
| `/sales/[saleId]/settlement` | Leftovers (bulk lot / buyout / donation / consignment), settlement summary, PDF and CSV |
| `/dashboard` | Sales, with items / to review / approved / approved value |
| `/sales/new` | Create a sale (only the name is required) |
| `/sales/[saleId]` | Sale workspace: **progress summary** (Capture → Review & price → Print & export, with the next useful action), grid/list inventory with search, status tabs, and **Filters** (category, room, needs-attention, sort). Filters live in the URL; scroll position is restored when you come back from an item |
| `/sales/[saleId]/items/new` | **Add item**: multiple photos per item, optional label / quantity / room, then **Analyze & add next** (rapid capture), **Review item**, **Save draft**, or **enter details and price yourself** |
| `/sales/[saleId]/items/[itemId]` | **Item review**: main photo, "Needs your attention", essentials (title, description, condition, working status, quantity, room), **Set price** + **Approve & next**, pricing research. Brand/model/material/size/notes, "What the AI saw", photo management and history are in expandable sections |
| `/sales/[saleId]/review` | **Batch review**: one item at a time; Previous / Skip / Full edit / Approve & next on phones and desktop; keyboard: A approve & next, ←/→ move, P price, E full edit; Undo reopens the last approval |
| `/sales/[saleId]/tags` | Tag center: choose which approved items to print (or reprint one from its item page), 4 or 8 per letter page, optional sale name / room / QR code. Approved prices only; lots print "for the set of N" |
| `/sales/[saleId]/export` | CSV, PDF inventory report, pricing evidence report |
| `/sales/[saleId]/report` | Printable inventory report (internal notes and rooms off by default; `?type=evidence` for the internal pricing evidence report) |
| `/settings` | Integration status, connection tests, failure simulation, demo sale |

### Core workflow

1. **Create a sale.**
2. **Add an item.** It's saved the moment you pick the first photo (or tap Save draft). Photos of one item stay together; order follows your selection, not upload speed. Tap a photo for the enlarged viewer (zoom, previous/next, make primary, reorder, choose whether the AI uses it, delete). A failed upload has to be retried or removed before you move on, and it can never attach to the next item.
3. **Analyze in the background.** The item shows `Analyzing` with its current step (reading photos → looking for comparables → working out a price). You can keep photographing. If a run takes much longer than usual, the item offers **Retry analysis** on the same item and photos.
4. **Review.** Fields the AI filled are marked "AI draft" until you edit them. "Needs your attention" collects unresolved checks (with a **Done** button each), inferred brand/model/material, unknown condition, and outdated prices.
5. **Price.** Add comparables (you must choose *Sold* or *Asking*), select retrieved listings you've checked, and **Update suggestion**. Or just type your own price — research isn't required, and the price is recorded as operator-set.
6. **Approve & next.** One approval policy everywhere (item page, phone bar, batch review, keyboard, API): unresolved checks, specialist flags and outdated suggestions must be acknowledged, and the server enforces it. Approving confirms the visible title, description and price.
7. **Print & export.** Print selected tags, export CSV, print or download reports.

---

## Saving, editing and reliability

- **Autosave.** Item edits save automatically (debounced) with a visible *Saving… / Saved / Couldn't save — Retry* state. Writes are serialized, so a slow response can never overwrite newer edits. Pending text is never labeled Saved.
- **No lost edits.** Clicking any in-app link (item arrows, Next to review, breadcrumbs, sale links) waits for pending edits to save; if saving fails you choose **Save and leave**, **Stay**, or **Leave without saving**. Browser back, reload and closing the tab send pending edits with a `keepalive` request.
- **Capture resume.** The in-progress item is remembered per sale; after a refresh the capture screen resumes it (with its uploaded photos, label, quantity and room) and lists recently added items from the server. Photos that hadn't finished uploading are not shown as saved.
- **Batch review** keeps each item's edited title and price when you skip or go back, and returns to the same item after Full edit.
- **Outdated suggestions.** Each recommendation stores a fingerprint of its inputs (identity, condition, working status, quantity, comparable content and selection). If any change, the suggestion shows as *out of date* everywhere — item page, inventory, batch review, CSV and reports — even after reload. A new suggestion never replaces a price you typed.
- **Approved items are locked** on the server: content, photos, comparables, pricing and analysis require **Reopen**. Room and internal notes stay editable. The approval record (acknowledged checks, price basis, content snapshot, the recommendation it used) is kept after reopening.
- **Analysis runs** are claimed atomically (two simultaneous requests can't start two runs), and every stage — draft, comparable retrieval, pricing — only writes while its run is still current, so a superseded run can't overwrite newer results.
- **Photo uploads** carry a client upload id, so a retried upload never duplicates a photo; a per-item limit (24) is enforced by the repository (and a database trigger in Supabase). Partial failures clean up stored files. Deleting a sale deletes its stored photo files.
- **AI photo selection.** Up to 8 photos are analyzed; open a photo to choose which. The item says when photos changed after the last analysis.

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
    auth/                    ← sessions (context.ts, session.ts), scrypt/token crypto, role permissions, Google sign-in (google.ts)
    billing/                 ← plan entitlements, usage/allowance checks, Stripe checkout, in-app plan switching, portal, webhooks
    estimates.ts             ← pure estimate math (sell-through, day discounts, commission, fees)
    import-grouping.ts, csv-import.ts ← bulk photo grouping and spreadsheet import
    db/
      repository.ts          ← Repository interface (the persistence boundary)
      supabase.ts            ← Supabase implementation (service role, server only)
      local.ts               ← JSON-file implementation (demo mode, atomic writes)
      seed.ts                ← "Maple Street" sample sale
      seed-company.ts, demo-catalog.ts ← demo company, users, illustrated catalog, sold history, 2,000-item sale
    storage/                 ← photo storage: Supabase Storage (private bucket) or local disk
    ai/
      provider.ts            ← AiProvider interface, error codes, cost estimates
      anthropic.ts           ← Claude vision + structured outputs
      qwen.ts                ← Qwen vision (OpenAI-compatible endpoint, JSON mode)
      request-text.ts        ← the request text both providers send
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
    services/queue.ts        ← durable analysis job queue (claim, lease, retry, per-company concurrency)
    services/accounts.ts     ← sign-up, sign-in, magic links, invites, members
    services/bulk.ts, estimates.ts, selling.ts, settlement.ts, history.ts
    services/photos.ts       ← upload validation + normalization (sharp)
    csv.ts, tags.ts, stats.ts, pdf/ (inventory, estimate, settlement reports)
  proxy.ts                   ← optimistic signed-out redirect (real checks are server-side)
  app/(home), (marketing), (auth) ← homepage, marketing pages, sign-in/up
  app/(app)/…                ← company pages;  app/api/… ← route handlers
supabase/migrations/         ← SQL schema
tests/unit, tests/e2e        ← Vitest + Playwright
```

### Data model

Tables (see `supabase/migrations/`, applied in order: `20260928000000_init.sql`, `20261001000000_ux_reliability.sql`, `20261010000000_company_platform.sql`, `20261020000000_platform_admin.sql`, `20261025000000_admin_accounts.sql`, `20261101000000_item_usage.sql`, `20261105000000_billing_locks.sql`, then `20261110000000_google_sign_in.sql`):

| Table | Purpose |
| --- | --- |
| `workspaces` | A company: plan, subscription status, trial end, billing period, Stripe ids, overage switch, settings (commission, default fees, estimate assumptions, report wording) |
| `users`, `memberships`, `sessions`, `invites`, `login_tokens` | Accounts, company membership with role, session and one-time token hashes (never raw tokens) |
| `sales` | Sale info, status, `next_item_number` counter |
| `items` | One sellable lot (single object or a group). Readable `item_number` per sale; unique `client_request_id` for idempotent creation. AI draft snapshot (`ai_draft`), field provenance (`field_sources`, `field_basis`), `location` (room), `draft_price`, analysis photo selection (`analysis_photo_ids`, `analyzed_photo_ids`), pipeline `ai_stage`, pricing freshness (`pricing_fingerprint`, `pricing_inputs`), approved fields, `approval_record`, `ai_price_at_approval`, `price_changed_by_operator`, `edit_count`, timestamps |
| `item_photos` | Many photos per item, ordered by `position`; the first is primary; `client_upload_id` for idempotent uploads |
| `comparables` | Comparable records with a stable per-item `ref_number` (C1, C2…), an explicit `price_type` (`asking` / `sold` / `unknown`), currency, source type (`manual` / `ebay` / `web_search` / `demo_fixture`), retrieval method, shipping and buyer's premium kept separate, `included` (operator selection for pricing) |
| `ai_analysis_runs` | Each vision analysis: provider, model, prompt version, input summary, structured output, latency, tokens, estimated cost, error code |
| `pricing_runs` | Each price recommendation: provider, input fingerprint, an **evidence snapshot** (copies of the comparables with used/not-used and why), guarded output, AI error if the rules fallback was used. Later edits never rewrite an earlier recommendation's basis |
| `item_revisions` | Field-level history (`old_value`, `new_value`, source `ai` / `operator`). Nothing is overwritten silently |
| `activity_log` | Human-readable history ("Operator changed price from $60 to $50", "Price tags printed") |
| `exports` | CSV / PDF / print events |
| `analysis_jobs` | Durable analysis queue: status, attempts, `run_after`, lease (`locked_until`); one active job per item |
| `usage_events` | Billable item analyses and AI cost, per company and period |
| `item_sales` | Sale-day transactions: quantity, tag and sold price, discount, payment, day, seller, void |
| `bulk_lots` | Leftovers grouped as bulk sale / buyout / donation / consignment, with amount received |
| `item_usage`, `billing_locks` | Free and paid item counting (reserve → counted / released); short leases so only one billing change runs at a time |
| `external_identities`, `pending_identities` | Google accounts linked to users (by Google's stable subject), and sign-ins waiting for proof of an existing account |
| `import_photos`, `rough_entries`, `demo_requests` | Import staging, walkthrough guesses ("about 200 books, $1–$3"), marketing demo requests |

Sales also carry `mode` (full / walkthrough), `client_name`, commission and fee overrides, estimate assumptions, `analysis_paused` and room assignments. Items also carry `represents_count` (walkthrough), `assigned_to`, `sell_status`, `quantity_sold`, `hold`, `bulk_lot_id` and edit presence.

**Reliability rules.** Item creation is idempotent: a repeated `client_request_id` returns the same item via the atomic `create_item()` SQL function. Every analysis ends in a reviewable draft or an explicit `error` state. A retry updates the same item. An in-flight analysis can't be started twice (atomic claim), and runs older than `ANALYSIS_STALE_MS` (default 5 minutes) can be retried. A superseded run's results are discarded at every stage. Re-analysis never overwrites fields the operator has edited.

**AI-vs-operator records.** The AI title and description live in `items.ai_draft` and `ai_analysis_runs.output`; the final values live in the item. The AI price lives in `pricing_runs` and `ai_price_at_approval`; the final price is `approved_price`. Timestamps (`ai_completed_at`, `approved_at`) and `edit_count` support later evaluation.

---

## Environment variables

Copy `.env.example` to `.env.local`. Every variable is optional.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Enable Supabase. Without them the app uses local demo storage. The service-role key is only used server-side |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Not used (auth is app-managed; the browser never talks to Supabase) |
| `ANTHROPIC_API_KEY` | Enables Claude vision analysis and AI pricing |
| `ANTHROPIC_MODEL` | Default `claude-opus-5` |
| `ANTHROPIC_EFFORT` | `low` / `medium` (default) / `high` |
| `AI_PROVIDER` | Force `anthropic`, `qwen` or `mock`. Unset: Anthropic if its key is set, otherwise Qwen |
| `QWEN_API_KEY` (or `DASHSCOPE_API_KEY`), `QWEN_MODEL`, `QWEN_BASE_URL` | Qwen on Alibaba Cloud Model Studio; defaults `qwen3-vl-plus` and the international endpoint |
| `QWEN_PRICE_INPUT`, `QWEN_PRICE_OUTPUT` | USD per million tokens; without them Qwen runs record tokens but no cost |
| `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET` | eBay Browse API (application token) |
| `EBAY_ENVIRONMENT`, `EBAY_MARKETPLACE_ID` | `production` / `sandbox`; default `EBAY_US` |
| `SEARCH_PROVIDER`, `SEARCH_API_KEY` | Optional web search: `tavily` or `serper` |
| `APP_URL` | Base URL used in tag QR codes |
| `DATA_DIR`, `DEMO_SEED` | Local demo storage location; auto-seed toggle |
| `ANALYSIS_STALE_MS`, `QUEUE_WORKERS` | Job lease / Retry threshold (default 300000 ms); parallel queue workers per server (default 4) |
| `CRON_SECRET` | **Required in production.** Protects `GET /api/queue/tick` (Vercel Cron sends it automatically); without it the tick refuses to run |
| `RESEND_API_KEY`, `EMAIL_FROM` | Email for invites and magic links (demo mode shows links on screen instead) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe billing (use test-mode keys) |
| `STRIPE_PRICE_PER_ITEM`, `STRIPE_PRICE_UNLIMITED`, `STRIPE_METER_EVENT` | Stripe price ids for the two plans and the per-item meter event name |
| `BILLING_ENABLED` | `true` turns on plans and checkout; anything else leaves billing off |
| `ANALYSIS_DAILY_LIMIT` | Analyses per business per 24 hours while billing is off (default 3,000) |
| `ALLOW_STRIPE_TEST_MODE` | Allows Stripe test keys on a Vercel production deployment |
| `PLATFORM_ADMIN_EMAILS` | Emails that can open `/admin` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Continue with Google (OAuth web client). The button stays hidden until both are set. Set them for Production only: Google accepts only the registered callbacks |

---

## Supabase setup

1. Create a Supabase project.
2. Run all eight migrations in filename order (SQL editor, or `supabase link` then `supabase db push`). They create the tables (including `platform_admins`, `admin_audit`, `email_outbox`, `item_usage`, `billing_locks`, `external_identities` and `pending_identities`), the `create_item()`, `reserve_item_numbers()`, `claim_next_job()` and `reserve_item_usage()` functions, `updated_at` triggers, the photo-limit trigger, RLS (enabled, with no public policies), and a **private** `item-photos` storage bucket. Existing projects only need the migrations they haven't run.
3. Set `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `.env.local`.
4. Optional: seed the demo company with `npm run db:seed` (its one-click sign-in only works in local demo mode, so on Supabase create your own company at `/signup`).
5. Open **Settings** and use **Test connection** to confirm.

Photos are served through `/api/photos/[id]` after an ownership check, so the bucket never needs to be public.

---

## AI configuration

**Which model runs in production.** The app supports Anthropic Claude and Qwen. Every production analysis so far (63, October 20 – December 3, 2026) used Qwen `qwen3-vl-plus`. Qwen was added as an alternative in `eecfce2` to cut cost: on a matched five-item experiment its estimated cost was about one-twelfth of Claude Sonnet 5's, with similar scores from one blinded reviewer (formal verdict **inconclusive**; see [Evidence and experiments](#evidence-and-experiments)).

**Anthropic.** Set `ANTHROPIC_API_KEY`. The provider (`src/lib/ai/anthropic.ts`) makes two calls:

- **Item analysis.** Up to 8 photos of one item (the operator can choose which) are sent together with the operator's optional label and notes. The response is constrained with **structured outputs** (a JSON schema generated from Zod), then validated and normalized. The prompt requires the model to separate *observed*, *inferred* and *unknown*; to return `null` rather than guess; never to claim functionality from photos; and to flag specialist review for art, jewelry, uncertain antiques and similar items.
- **Pricing.** Only runs when there is at least one usable comparable. The model sees only the comparables you have (referenced as `C1`, `C2`… and mapped back to real IDs), with asking and sold clearly labeled, and shipping and buyer's premium listed separately. Its output then passes **deterministic guardrails** (`pricing/engine.ts`):
  - Invented comparable IDs are dropped.
  - "Strong" evidence requires at least two relevant sold comparables.
  - Asking-only evidence is capped at "moderate", and demo-only evidence at "weak".
  - Price order is repaired; an abstention clears all prices.
  - With zero usable comparables the result is always *insufficient*, and the AI is never called.

If AI pricing fails, the transparent rules engine is used and labeled as such — and the same guardrails apply to that fallback (demo-only evidence can never be graded strong). Non-USD comparables are excluded from USD pricing with an explanation; there is no currency conversion. The rules' asking-price discount, condition factors and estate-sale factor are **prototype assumptions**, shown to operators under "How this is calculated", not validated market data. Requests use adaptive thinking and the server-side refusal fallback (`fallbacks: "default"`). Friendly messages are shown for bad keys, quota or rate limits, timeouts, outages, malformed output and refusals. Every run is recorded with model, latency, tokens and estimated cost.

**Using Qwen instead.** Set `QWEN_API_KEY` (from Alibaba Cloud Model Studio) and `AI_PROVIDER=qwen`. The Qwen provider (`src/lib/ai/qwen.ts`) uses the same prompts, the same Zod validation and the same pricing guardrails, through Model Studio's OpenAI-compatible endpoint (`QWEN_BASE_URL`, international by default). `QWEN_MODEL` must be a vision model your account can use (default `qwen3-vl-plus`). The JSON schema is given in the instructions with JSON mode on, since Qwen has no equivalent of Claude's schema-constrained outputs, so malformed replies are rejected rather than prevented. Cost per analysis is tracked only when `QWEN_PRICE_INPUT` and `QWEN_PRICE_OUTPUT` (USD per million tokens) are set. Settings → **Check connection** lists the account's models without using tokens. Removing `AI_PROVIDER=qwen` switches back to Anthropic.

**Confidence display.** The app shows evidence grades (Strong / Moderate / Weak / Insufficient) and specific warnings ("No verified sold prices found", "Condition could not be confirmed"). It never shows numeric confidence percentages.

**Testing failure handling.** Settings → Testing tools → **Fail next analysis** makes the next analysis fail on purpose. The item and photos stay saved, the item shows "Analysis failed", and Retry updates the same record.

---

## Comparable pricing

**The limitation, stated plainly:** there is no legitimate, freely available API for *sold* prices across marketplaces. This prototype does not scrape, bypass logins or CAPTCHAs, or work around platform terms.

| Source | Status | Data |
| --- | --- | --- |
| **Manual entry** | ✅ Fully working, always available | Operator-entered asking or sold prices, URL, date, location, condition, shipping, notes |
| **eBay Browse API** | ✅ Working in production (64 searches, 511 listings saved, October 20 – December 3, 2026). Each search sends only the first AI search term, filters only to fixed-price and best-offer listings, and keeps up to 8 results in eBay's order. Only 1 of the 511 listings was selected for pricing, so most prices fell back to the AI estimate or the rules engine. Listing relevance was not measured | **Active listings only**, so every result is an **asking price**. Results arrive as **candidates to check** — never used for pricing until the operator selects them (search rank isn't proof of a match). Sold prices need eBay's Marketplace Insights API, which is partner-restricted and not used |
| **Web search (Tavily / Serper)** | Implemented, optional, **not verified end-to-end** (no key) | Research **leads** only. The price type is `unknown`, and a lead is excluded from pricing until the operator confirms the price and marks it asking or sold |
| **Facebook Marketplace** | Manual comparable source | No public API. Paste the listing URL and price with Add Comparable |
| **Research links** | ✅ Working | eBay sold, eBay active, Marketplace and Google searches for the AI's suggested search terms, opened in your own browser |

Asking and sold prices are never mixed. Each comparable carries a C-number and a badge; the add form has no default (you must pick Sold or Asking); comparables you entered can be fully edited. "Use for pricing" (your selection) and "Used in the current suggestion" (what the recommendation actually relied on, with the reason for anything set aside) are shown separately. The research box has an editable query from the start, even before analysis. CSV and reports label every comparable with its C-number and ASKING or SOLD.

To add a new source, implement `ComparableProvider` in `src/lib/comps/providers/`, label `price_type` honestly, and register it in `src/lib/comps/index.ts`.

---

## Pricing and usage

Pricing lives in `src/config/plans.ts`:
- **Free:** every real business gets its **first 100 successfully analyzed items free, once**, shared across all its users and projects.
- **After that, the business chooses** **pay per item ($0.10)** or **unlimited ($99/month)**.

**Payments (Stripe) are built but stay switched off** unless `BILLING_ENABLED=true`. On the live site, the December 1, 2026 check found the Plan & usage page offering both plans (billing on) with no production subscription yet. This was not re-checked on December 5. While off, the choices show "Billing setup is coming soon", the checkout and portal endpoints return 404, webhook events are acknowledged and ignored, and no subscription unlocks anything.

With billing on (`src/lib/billing/stripe.ts`):
- **Checkout.** Owners pick a choice on Plan & usage and pay on Stripe Checkout. Unlimited is a $99/month price; pay-per-item is a $0.10 metered price fed by the `analyzed_items` Billing Meter.
- **Webhook.** `/api/billing/webhook` verifies the signature, then looks up the subscription's current state from Stripe for `checkout.session.completed`, `customer.subscription.created/updated/deleted` and `invoice.paid/payment_failed`, so late or out-of-order events can't overwrite newer state.
- **Usage reporting.** Each newly counted pay-per-item item is sent to the meter once, using the usage record's id as the event identifier, so a retry is never billed twice. Anything that fails is retried by the queue tick.
- **Canceling.** A canceled subscription returns the business to the free start (used free items stay used).
- **Failed payments.** A failed payment never locks existing work; it only pauses analysis of new items, with a message to update the card.
- **Customer portal.** "Manage payment and invoices" opens Stripe's customer portal to update the card, see invoices and cancel. Portal plan switching is off: Stripe doesn't allow switching to a metered price there.
- **Changing plans in the app.** Plan & usage → Change plan; owners only; the exact charge and date are shown before confirming (`src/lib/billing/switch.ts`).
  - **Pay per item → Unlimited** takes effect immediately. $99 is charged now, and a declined card changes nothing. The pay-per-item plan stops renewing and bills the items analyzed before the switch on its normal final invoice, so usage is never lost or double-billed.
  - **Unlimited → Pay per item** takes effect when the paid month ends, using a Stripe subscription schedule. There's no charge now, and it can be undone ("Keep Unlimited") until then.
  - **Which plan pays for an item:** each item is charged under the plan in effect when its analysis succeeds.
  - **No double charges, even across server instances:**
    - **One change at a time.** Billing changes (switches, "Keep Unlimited", checkout) hold a short lease in the database (`billing_locks`, `acquire_billing_lock()`), so simultaneous requests on different servers get "a plan change is already in progress" instead of acting twice.
    - **Retries never buy twice.** The $99 purchase uses a Stripe idempotency key that stays the same for the same subscription and card, so a retry can't create a second purchase.
    - **Crashes and restarts recover.** An Unlimited subscription created by an attempt that crashed or restarted is found and reused; a dead server's lease expires after 2 minutes.
    - **Checkout.** It expires any older unpaid checkout first, so two tabs can't both be paid.
  - **Cancelling in the portal** (to stop a plan at the end of its period) also cancels a scheduled switch to pay per item, since Stripe releases the schedule. Plan & usage then shows "canceled, ends on <date>", and a switch to pay per item is refused until the cancellation is undone. Paid access continues until that date; pay-per-item usage up to then is billed on the final invoice.
- **Test keys on the live site.** On a Vercel production deployment, Stripe test keys are refused unless `ALLOW_STRIPE_TEST_MODE=true`.
- **Library version.** The Stripe library (v23) uses API version `2026-09-30.endive`, matching the webhook destination.

**What counts as an item:** one inventory record whose photos the AI successfully analyzed, however many photos it has.
- Its first successful analysis counts once.
- Re-analysis, failed analyses and automatic retries never count.
- Deleting an item doesn't give it back.
- Manual pricing, estimates, selling and settlement are never metered. The demo company is never metered.

**How it's enforced (`item_usage` table, `src/lib/billing/entitlements.ts`):**
- **Reserve before processing.** Allowance is reserved before an analysis is queued, by `reserve_item_usage()` in Postgres (locked per company) or by an atomic write in local mode. Simultaneous and bulk requests on any server can't exceed 100 or count an item twice.
- **Count on first success.** When the analysis succeeds, the reservation becomes *counted*.
- **Release on failure.** If the analysis fails (after automatic retries), the reservation is released. Deleting an item still waiting for analysis also releases its reservation.
- **Clean up stale reservations.** Reservations left by work that ended without finishing are released after 30 minutes.
- **Past 100 with no paid choice,** new analyses get HTTP 402 `billing_choice_required`:
  - Owners see the two choices.
  - Other team members are told to ask the owner.
  - Existing work stays available, and re-analyzing a counted item is still allowed.
- **Usage display.** Owners see "N of 100 free items used" in the header and on **Plan & usage** (`/billing`).
- **Existing usage was carried over, not reset.** Items already analyzed by real AI were counted in the order they were analyzed: the first 100 as free items, anything beyond as *legacy*, which is counted but never charged.
- **Subscriptions.** A company counts as paid only with an **active** subscription on `per_item` or `unlimited`. Earlier paid plans (Professional, Business, Enterprise) keep working. Team size isn't limited.

**Other rules:**
- With billing on, a failed payment or canceled subscription makes the company **read-only** (HTTP 402 on writes); viewing and exports still work.
- While billing is off, a daily safeguard (`ANALYSIS_DAILY_LIMIT`) limits runaway use.
- Background analysis: requests enqueue durable jobs; `after()` drains the queue right away and `GET /api/queue/tick` (Vercel Cron every minute) picks up anything left, including jobs whose worker died.

## Platform admin dashboard

`/admin` is EstateAssistant's private operating dashboard: overview, businesses (with detail), users, projects (read-only support view with photos), AI usage and reliability, customer-recorded sales, and access and audit. It shows **real customer records only**: demo companies, sample users and projects, and offline test or fixture analyses are excluded. Revenue reporting isn't built yet: the overview says whether payments are enabled (from `BILLING_ENABLED`) and points to Stripe for payments and invoices. Customer-recorded sales are the customers' own transactions, not EstateAssistant revenue. Every support view of a project or business, and every access change, is written to the audit log. Support views are read-only: there's no impersonation or data editing.

**Who gets in.** Platform-admin access is separate from customer roles (company owners and admins never get it). It needs both:
1. an approved email, granted in **Admin → Access & audit**, by `npm run admin -- grant EMAIL`, or listed in `PLATFORM_ADMIN_EMAILS`; and
2. a **confirmed** address: the person clicked a confirmation link that was actually emailed to them. Typing an approved address into sign-up is not enough, and links shown on screen in local mode don't count.

Access is re-checked on every request, so it takes effect as soon as the email is confirmed. An approved person who hasn't confirmed sees a "Send confirmation email" notice. Anyone else gets "Not found" for every `/admin` page and `/api/admin` endpoint.

**Signing in as an admin.** Admins don't need a customer company or project.
1. Open `/admin/signin` (for example `http://localhost:3000/admin/signin`).
2. First time: choose **Create admin account** and enter your name, your approved email and a password (at least 10 characters). If an account with that email already exists, it is reused unchanged (same password and data) and only a confirmation link is sent.
3. Open the confirmation email and click the link. It works once and expires after 24 hours. Then press **Confirm my email**.
4. Sign in with your email and password to reach `/admin`.
5. Later visits: sign in at `/admin/signin`. **Forgot password?** emails a one-time reset link that expires after 30 minutes. Resetting signs out every existing session.

Creating an account with an address that isn't approved is refused. A customer account without a grant can't sign in there either. The sign-in, create, verify, forgot and reset pages are public. Every other `/admin` page and `/api/admin` endpoint is checked on the server. Customers reset passwords at `/forgot-password`.

**Grant / revoke.**
- In the dashboard: **Admin → Access & audit** → *Grant admin access*, or *Revoke* next to a name.
- From the server: `npm run admin -- grant EMAIL`, `npm run admin -- revoke EMAIL`, `npm run admin -- list`.
- A revoke ends access on the person's next page load, including sessions that are already signed in. It overrides `PLATFORM_ADMIN_EMAILS`. Admins can't revoke themselves.

**Required setup:** email delivery (`RESEND_API_KEY`, `EMAIL_FROM` with a verified sending domain). Without it nobody can confirm an address, so grants stay **pending**. `EMAIL_TRANSPORT=outbox` stores messages in the local data file instead of sending them. It exists for automated tests only and is refused when Supabase is configured.

## Accounts and data isolation

Authentication is app-managed (scrypt password hashes, httpOnly session cookie storing only a token hash, magic links, invites) so local mode and Supabase behave identically. Every service call resolves the signed-in user's company and role on the server and scopes every read and write to that company; Supabase RLS stays deny-all and only the server (service role) touches the database. `src/proxy.ts` only does an optimistic cookie check for redirects.

**Continue with Google** (`src/lib/auth/google.ts`, `src/lib/services/google-accounts.ts`) uses OpenID Connect with PKCE, state and nonce, asks only for `openid email profile`, and checks the ID token's signature. Returning users are matched by Google's stable account id, never by email. A Google email that matches an existing account needs proof: the account's password, or an emailed link opened in the same browser. Claiming a never-confirmed account by email removes its old password and sessions in one transaction. Google never confirms an email for platform-admin access.

- Callbacks registered in Google Cloud: `http://localhost:3000/api/auth/google/callback` and `https://www.estateassistant.xyz/api/auth/google/callback`.
- The Google app is **External** and in **Testing**. Because it requests only name, email and profile, any Google account can sign in without being a listed test user, as Google's documentation says and the live test above confirmed. The consent screen shows the domain rather than the app name until branding is verified. Publishing it would need privacy policy and terms links.

**Emailed links** (sign-in links and email confirmation) on an unconfirmed account that has a password ask for that password, or a new one, before signing in or confirming. Choosing a new one ends every session, so someone who pre-created an account with another person's email loses access.

## Testing

```bash
npm test          # 228 unit/integration tests (227 passed, 1 skipped on December 5, 2026)
npm run test:e2e  # 50 Playwright tests (desktop + phone)
```

- **Unit / integration (Vitest).** Covers AI output validation and normalization, pricing schema and guardrails, asking-vs-sold handling, evidence grading, status transitions, CSV escaping and formula-injection protection, tag logic, and sale stats. Service tests run against the real local repository and photo pipeline: idempotent creation, failure then retry without duplicates, operator edits surviving re-analysis, abstention with zero comparables, and approval that keeps both prices. The Anthropic provider is tested against a **local fake API server**, which checks request shape, structured-output parsing, reference mapping and error mapping.
- **End-to-end (Playwright).** Runs against a production build on port 3217 (override with `E2E_PORT`) with `AI_PROVIDER=mock`, `ANALYSIS_STALE_MS=5000` and an isolated data directory. No paid APIs are called. Covers: the B2B flow (sign up → free start → invite staff → bulk photo import with split → queued analysis → bulk approve with skipped items → estimate PDF and client report → staff sells on a phone (double-sell refused) → leftovers buyout → settlement numbers and CSV); the 100 free items, then a billing choice; JPEG, PNG and HEIC uploads on one item; Continue with Google against a stand-in Google; company isolation (API, page and photo access); the homepage's four options, the walkthrough without a calculator, pricing copy and demo requests; real-company zero totals that update with real activity, the demo company's entry/exit with session restore, and every top-left logo returning home; that the old public preview routes are gone and app pages require sign-in; the full single-item workflow (3 photos → draft → autosaved edits → 2 manual comparables → recommendation → price override with acknowledgement → approve → reload → print one tag → CSV → report/PDF); rapid capture with a failed upload (no cross-item leakage) and resume after refresh; outdated suggestions surviving reload; stalled-analysis retry; edits saved on in-app navigation and browser back; server-enforced acknowledgements, approved-item lock and partial sale updates; batch review picking up finished analyses; the phone batch-review flow (skip/back, full edit round-trip, Approve & next, Undo); and a 320 px check that nothing is clipped or off-screen on every page. Tests fail on any browser console error.
- **Mock-provider test hooks:** a quick label containing `[slow]` makes analysis take ~3 s; `[stall-once]` makes the first analysis of an item hang for 25 s.

---

## Deploying to Vercel

1. Create the Supabase project and run all eight migrations (see [Supabase setup](#supabase-setup)). **Supabase is required on Vercel:** without it the app refuses to start, because local file storage lives in `/tmp` there and would be wiped between requests.
2. Import the GitHub repository in Vercel. The framework is detected as Next.js.
3. Set the environment variables (Production): `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, the AI key(s) and `AI_PROVIDER`, the eBay keys, `RESEND_API_KEY` and `EMAIL_FROM` (an address on your verified domain), `APP_URL` (the public URL, used for tag QR codes), `CRON_SECRET` (any long random string), and `PLATFORM_ADMIN_EMAILS` if you want admins pre-approved. Leave `EMAIL_TRANSPORT`, `DEMO_SEED`, `ENABLE_DEMO_COMPANY` and `SIGNUP_LIMIT_PER_HOUR` unset.
4. Deploy. Analysis runs after the response via `after()` (Vercel `waitUntil`), with `maxDuration = 300` on the analyze and queue routes. The `vercel.json` cron calls `/api/queue/tick` every minute to pick up queued or interrupted analyses; per-minute crons need a paid Vercel plan.
5. Photos are resized in the browser to stay under Vercel's 4.5 MB request limit; a photo that can't be resized (for example HEIC in Chrome) and is still too large gets a clear "too large" message.
6. Every push to `main` redeploys automatically; other branches get preview URLs.

---

## Known limitations

- **Local demo mode** is single-machine and single-process. Use Supabase for anything real.
- **Paging** is server-side for what's sent to the browser, but the server still loads a sale's items to filter them. That's fine for a few thousand items per sale; much larger sales should move filtering into SQL.
- **Selling on two phones at once** re-checks the remaining quantity before recording a sale; on Supabase this is a read-then-write, not a database transaction, so a true simultaneous sale of the last unit could double-record (voids fix it). A conditional update is the next step.
- **Bulk import** can't resume after the tab is closed, but re-choosing the same photos skips everything already uploaded (idempotent ids).
- **Stripe** was tested end to end only in a Stripe sandbox; no production company had a paid plan as of December 1, 2026. **Email** delivery was verified live with Resend's test sender, which can only email the account owner until a sending domain is verified.
- **eBay** search works in production but results are often related rather than matching items (see [Comparable pricing](#comparable-pricing)); eBay provides asking prices only. Whether eBay's API license allows using its listings to suggest prices is an open question needing legal review or eBay's permission before a public launch. **Web search** (Tavily / Serper) is not verified live.
- **Billing edge case:** an item queued for paid analysis that finishes after the subscription's payment fails is counted as legacy and not billed (`markItemCounted` in `src/lib/billing/entitlements.ts`).
- **Without an API key,** the offline analyzer doesn't recognize anything in photos (it's labeled as such).
- **HEIC from iPhone:** converted to JPEG in browsers that can decode it; elsewhere (for example Chrome on a desktop) the upload is refused with a message asking for JPEG or PNG. The server's image library can't decode iPhone (HEVC) HEIC itself. Real Safari/iPhone conversion hasn't been verified on the live site.
- **Google sign-in** for platform admins hasn't been verified live. The Google app is in Testing, so the consent screen shows the domain rather than the app name.
- **Background analysis** runs from a durable job table. If a worker dies, its job's lease expires (`ANALYSIS_STALE_MS`, default 5 min) and the next queue tick (cron) retries it; Retry on the item also works.
- **Dollars only.** Non-USD comparables are excluded rather than converted.
- **Printing:** the app records that printing was *requested* (the print dialog opened), not that it completed.

---

## Evidence and experiments

[`docs/evidence/`](docs/evidence/) holds the submission's records: aggregate counts, scripts and scores only, with no credentials, customer records or photos.

- **Claude vs. Qwen follow-up experiment** (December 5, 2026), in [`docs/evidence/experiment-2026-12/`](docs/evidence/experiment-2026-12/): 5 new items, identical photos and instructions, blinded A/B review by one reviewer, pre-registered criteria and a $1 budget cap.
  - Both models identified 4 of 5 items correctly and 1 partly. Factual corrections were needed on 2 Claude outputs and 1 Qwen output. Neither had major issues.
  - Estimated cost per 1,000 analyses: about $18.60 (Claude Sonnet 5) vs. $1.52 (Qwen). Mean response time: 8.8 s vs. 12.5 s. All 10 calls succeeded on the first request.
  - **Verdict: inconclusive.** The simplified form didn't count individual minor issues, so one criterion can't be determined. Small sample, one reviewer; see `results.md` for every limitation.
- **Production evidence** ([`2026-12-05-findings.md`](docs/evidence/2026-12-05-findings.md)): what the app recorded in production from October 20 to December 3, 2026 (analysis runs, eBay searches and listings, pricing runs), how the eBay search works, and earlier cost estimates from unmatched workloads. Collected with read-only queries ([`count-queries.cjs`](docs/evidence/count-queries.cjs)).

---

## Branding

The logo is an "EA" monogram shaped like a house: the A's angled strokes and crossbar form the roof, and the E's stem and arms form the house. It lives in `src/components/brand/logo.tsx` (`LogoMark`, `LogoLockup`, `Logo`), with static copies in `public/brand/` (icon and horizontal, green and white) and the favicon in `src/app/icon.svg` (white mark on a deep-green tile). Keep the path data in sync if you change it.
