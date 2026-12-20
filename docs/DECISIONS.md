# DECISIONS — vocreations.com

Past-tense log of non-obvious calls: **why** something is the way it is, and what
changed. Append-only. Each entry has a `topic` key and a date.

**Reading rule:** the **latest entry on a `topic` wins.** A newer entry on the
same topic supersedes older ones (recency decides) — you do not need to find and
edit the old entry. For present-tense "how it works now," see
[SITE.md](SITE.md); this file is only the why/history.

---

## topic: campaign-accountability — _2026-06_

Built a daily **campaign accountability digest**: per active campaign, per creator, are
they posting vs a target (default **4 posts/creator/day**, `DAILY_POST_TARGET`). Posts to
Slack **#campaigns**. Engine: [`lib/queries/accountability.ts`](../lib/queries/accountability.ts)
(the one metric definition) → [`lib/digest/campaign-digest.ts`](../lib/digest/campaign-digest.ts)
(render + orchestrate) → `scripts/campaign-digest.ts` (`npm run digest:campaign`, dry-run
default) + `app/api/cron/campaign-digest` (strict, daily). New env
`SLACK_CAMPAIGNS_WEBHOOK_URL`; `notifySlack(text, url?)` now takes a channel webhook.

- **The only honest metric is posts/creator/day = latest − previous `lifetime_posts`.**
  Sideshift is lifetime-only with **no per-platform split per creator** (`topCreators[]` is
  `{id,name,totalViews,totalPosts}`; `platformBreakdown` is program-level only). So "1x/day
  on 4 platforms" is NOT reconstructable — it collapses to a flat per-creator posts target.
  **This is the known limitation, by data design, not a TODO.**
- **Gaps are normalized.** A failed sync skips a day, so the delta spans `latest − previous`
  snapshot dates and the target scales (`target x gapDays`). A creator with a single snapshot
  is `no_data`, never a fabricated zero.
- **Active-campaign source = `programs WHERE status='active'`** (driven by the daily sync),
  NOT the Campaign Tracker sheet. Only a program with a *fresh daily snapshot* can be held
  accountable; the sheet is human intent that drifts (verified 2026-06-10: the sheet lists
  Aonic/eComrads/CoWorker/Morphic active, but those exist in our DB only as `status=ended`
  backfill frozen at 2026-06-07 — `status='active'` correctly excludes them). The 27 backfill
  brands are all `ended`, so a frozen historical snapshot can never masquerade as today's.
- **Stop conditions (brief).** The cron runs `strict`: if the latest `sideshift` sync run is
  not status=ok AND dated today, it posts `SYNC STALE : <last good date>` and renders NO
  numbers. Ended campaigns drop out by status. Every printed number traces to a snapshots row.
- **KNOWN BLOCKER (shared with `topic: alltime-repull`): only `#Allinmotion (CPM Creators)`
  syncs live** — prod has the single `SIDESHIFT_API_KEY` (Vo Creations company), not the
  multi-brand `SIDESHIFT_KEYS`. Allinmotion is the agency's internal CPM pool, not a client
  campaign, and has posted 0 net content since 2026-06-07. The engine is campaign-agnostic and
  auto-covers Aonic/eComrads/CoWorker the moment their brand keys are added. **Verified Phase
  0/2:** DB latest snapshot posts == live Sideshift API, 25/25 exact; digest deltas trace to
  the raw snapshots rows.
- **CLIENT-ONLY FILTER — built (2026-06-10).** #campaigns is client campaigns only, so the
  internal pool is excluded at the source: `EXCLUDED_COMPANY_NAMES = { "Vo Creations" }` in
  [`lib/queries/accountability.ts`](../lib/queries/accountability.ts) drops any program whose
  `company_name` is in the set from `buildAccountabilityReport` — it cannot drive `asOf` or
  render a section (programs with a null company_name are kept). That is the **single reversal
  point**: empty the set to let the internal pool back in. Consequence today: with Allinmotion
  (company "Vo Creations") the only live program, the report is correctly **empty** until the
  client brand keys land. Verified by dry-run (below).
- **Metric APPROVED (Danny, 2026-06-10); NOT activated.** The posts/creator/day metric and the
  behind vs no-data distinction are signed off, and the engine is merged to `main` ready to run.
  But the digest does NOT post and the cron does NOT fire until the checklist below. Two
  independent off-switches keep it dark: (a) `/api/cron/campaign-digest` is absent from
  `vercel.json` `crons` (never scheduled), and (b) `SLACK_CAMPAIGNS_WEBHOOK_URL` is unset, so
  `notifySlack` returns false (no post). **Do NOT activate against `#Allinmotion` alone** — it is
  the internal Vo Creations pool, not the client accountability target.

**Activation checklist — flip the digest live to #campaigns (do ALL, in order):**
1. **Add the client brand keys.** Put the Aonic, eComrads, and CoWorker Sideshift API keys into
   `SIDESHIFT_KEYS` (Vercel **and** `.env.local`). Until this, the only `status='active'` program
   is the internal `#Allinmotion` pool, so there is nothing real to post — do not activate first.
2. **Verify ingest.** After the next 09:00 UTC sync, confirm `programs WHERE status='active'`
   includes the client campaigns with a snapshot dated today, then run `npm run digest:campaign`
   (dry-run) and check they render with real deltas.
3. **Internal-pool exclusion — already built, nothing to do.** The client-only filter
   (`EXCLUDED_COMPANY_NAMES`, see above) keeps Allinmotion / company "Vo Creations" out of the
   digest permanently. To include it again, empty that set in `lib/queries/accountability.ts`.
4. **Set the channel webhook.** Create a Slack Incoming Webhook bound to #campaigns; set
   `SLACK_CAMPAIGNS_WEBHOOK_URL` in Vercel (and `.env.local` for local posting).
5. **Register the cron.** Add to `vercel.json` `crons`:
   `{ "path": "/api/cron/campaign-digest", "schedule": "30 9 * * *" }` (after the 09:00 sync; uses
   the existing `CRON_SECRET` Bearer). Deploy by merging to `main`.
- **Deactivate / rollback:** remove the `vercel.json` cron entry, or unset
  `SLACK_CAMPAIGNS_WEBHOOK_URL` (posts become no-ops). No code change needed either way.

**Why:** an audit-tone "who is behind today" digest mirrors the sales-CRM daily intelligence,
pointed at creator posting. Proving it against live data before scheduling was the explicit
gate — the data turned out to expose that only one (internal) campaign is wired, which is the
real finding to act on (supply brand keys) rather than ship a digest over frozen data.

## topic: security — _2026-06_

Enabled **Row Level Security on every public table** (migration
`0002_enable_rls_public.sql`), with **no policies**.

**Why:** Supabase serves a PostgREST data API at `https://<ref>.supabase.co/rest/v1/<table>`
authenticated by the **anon key — which is public** (it ships to the browser for auth).
With RLS off, anyone with that key could read/write the tables directly (verified: anon
`GET /rest/v1/creators` returned live PII before the fix). The app does **not** use that
API — confirmed all data access is Drizzle over the direct/pooled Postgres connection
(`supabase.*` calls are auth-only: signInWithOtp/OAuth, getUser, exchangeCodeForSession,
signOut). That connection is the `postgres` role (`rolbypassrls = true`), so RLS does not
affect it.

**Effect:** RLS enabled + zero policies = deny-all for the `anon`/`authenticated` PostgREST
roles; the Drizzle app path bypasses RLS and is unaffected. Verified after: anon SELECT → 0
rows on all 7 tables, anon INSERT → 401 "violates row-level security policy", Drizzle reads
still return all rows. No `service_role` key is referenced anywhere in the codebase (clients
use only `NEXT_PUBLIC_SUPABASE_ANON_KEY`). If a product ever needs the Supabase data API,
add real policies then — do not just disable RLS.

## topic: sideshift-multikey — _2026-06_

Each Sideshift API key is scoped to **one company** and sees only that company's
programs — verified: the "Vo Creations" key returns exactly 2 programs (`#Allinmotion`
active + `Makon AI` archived) and **cannot** see other brands (BlackBox, Codédex, Fable…)
or their creators. A single key is why the live board had ~25 creators.

- **`SIDESHIFT_KEYS`** is the list of EVERY brand key. Two accepted formats (parsed in
  `configKeys()`, `lib/ingest/sideshift.ts`): a **JSON map** `{"BlackBox":"sk_live_…",…}`
  (preferred — the Apps Script format; keeps the brand label for the per-key coverage report)
  OR a flat comma/space/newline list. `SIDESHIFT_API_KEY` (single) stays as a fallback.
- The adapter iterates all keys and remembers which key each program came from, so the daily
  cron now covers all brands, not one. `fetchAllPrograms()` also returns per-key **coverage**
  (programs / creators / views) so a dead or wrong key shows up as a 0-row line.
- **Archived programs are reachable:** ended programs report `status=archived` (NOT `ended`);
  `GET /programs?status=ended` returns 0. `listActivePrograms()` filters `status=active`; the
  repull lists with **no status filter** (all statuses) and normalizes archived → `ended`.
  Before this, the adapter's `status=active`-only listing silently skipped archived programs.

**Why:** the agency runs many brands, each its own Sideshift company/key; covering only one
under-collected the platform. Supersedes the single-`SIDESHIFT_API_KEY` assumption in
`topic: sideshift-api` (that entry's endpoint contract is otherwise unchanged).

## topic: alltime-repull — _2026-06_ (creator merge + brand_key dedup + tripwire)

Refines the earlier `alltime-repull` entry after the multi-brand cron went live (3 brands:
aonic/ecomrads/coworker) and created **real-uid creator rows that duplicated the backfill rows**
(16 humans double-counted, ~20.5M views). The repull now reconciles identity at TWO grains:

- **Creator merge (one human = one creator_id).** CANONICAL = the cron-created real-uid row.
  `scripts/repull-alltime.ts` MERGEs a synthetic `backfill:` dup into it (re-point
  snapshots/campaign_accounts/program_creators conflict-safe, drop the synthetic row); RE-KEYs a
  backfill row when no cron twin exists yet. A backfill row CONTESTED by ≥2 real uids (a
  repurposed handle reused across campaigns) is HELD, never mis-merged.
- **Confirmed multi-uid → ALIAS.** When one human ends up with two REAL uids (repurposed handle),
  the secondary uid is ALIAS-MERGEd into the canonical AND recorded in **`creator_aliases`**
  (migration 0005). `upsertCreator` (`lib/ingest/sync.ts`) consults that table FIRST, so a future
  sync that still sees the secondary uid in topCreators routes to the canonical row → the merge is
  permanent (a plain delete would un-merge next sync). Confirmed cases are an explicit allowlist
  (`CONFIRMED_MERGES`) — extend per human (Johnathan Jen, 2026-06: `0NC7…` canonical, `MwVh…` alias).
- **Program-level brand_key dedup.** The backfill is per-BRAND, the live cron per-TIER.
  `programs.brand_key` (migration 0004) links them; `allTimeBoard` keeps live-tier rows and drops
  a brand's backfill/anchor row once a LIVE tier row exists for that (brand_key, creator) — one
  source per (brand_key, creator). **Provable no-op until brand_key is set** (all NULL → every row
  kept). Anchors go on the per-brand backfill program; capture% = brand-backfill-latest /
  brand-API-total (brand grain, not per-tier).
- **Lossless caveat + TRIPWIRE.** Dropping the anchor in favour of live tiers is lossless ONLY
  while the live tiers cover the brand total — true today (all 3 cron brands have 0 ended tiers,
  verified: 0 creators undercounted). If a brand later gains a tier that **ended before it was
  live-synced**, the dropped anchor would carry views the live tiers don't. Instead of a
  speculative MAX guard, the daily cron runs `anchorDropLoss()` (`lib/queries/leaderboard.ts`)
  and logs `anchor_drop_would_lose_views` to `sync_runs` + Slack with the exact brand/creator/delta
  — empty today, names the precise case to fix if it ever fires.
- **Apply order (no double-count window):** deploy the dedup+alias CODE first (no-op while
  brand_key NULL + aliases empty) → migrate 0004+0005 → `--apply` (merge/alias/re-key + brand_key)
  → `--apply --anchor`. Populating brand_key/aliases is what ACTIVATES the already-deployed dedup,
  so the board never sits anchored-but-un-deduped. Verified by an independent read-only pass:
  double-count 16→0, alias permanence, foldInto conflict-safety, override fires only for the
  allowlist, dedup/alias no-op today.

## topic: alltime-repull — _2026-06_

All-time totals undercounted Sideshift by 6–96% per creator (Kiera 13.4M vs ~28.6M; Casey
Arena effectively missing) because all-time was rebuilt by **summing date-windowed per-video
CSVs**, which omit older videos/campaigns. The fix repulls the SOURCE of truth — the API's
per-program lifetime `topCreators[]` — across every brand key and every program (active +
archived), grouped by the stable creator uid. Tool: `scripts/repull-alltime.ts`
(`npm run repull:alltime`, dry-run by default; reuses `topic: sideshift-multikey`).

- **Identity re-key.** The CSV backfill created creator/program rows under SYNTHETIC ids
  (`backfill:kiera-par`); the API keys on the real Sideshift uid. The repull **re-keys** each
  backfill row to its real uid via, in order: (a) a DB row already on the uid; (b) the master
  roster CSV `external_id` → canonical name (seed-convergent — the seed matches `external_id`
  first, so a re-keyed row is the SAME row the email seed attaches to); (c) handle; (d) a
  tolerant name match (`lib/ingest/match.ts`: Last,First / casing / whitespace / accents, ghost
  rows excluded). **Ghost / ambiguous / unmatched / merge-conflict are HELD for manual review —
  never force-matched, never auto-duplicated.** Programs get the same re-key (backfill program →
  real id by brand name).
- **All-time anchor + window-confidence guard (#5).** All-time ALWAYS anchors to the API total.
  The 7/30-day WINDOW is gated by **capture% = backfill latest / API all-time** per (program,
  creator):
  - **≥ 70% → ADDITIVE SHIFT** (`+ (API − current)` on every non-live snapshot): latest equals
    the API total AND the real recent deltas are preserved. Additive, NOT proportional —
    proportional would inflate deltas by the all-time miss ratio.
  - **< 70% → WARMING-UP**: write the all-time anchor (`snapshots.source='anchor'`, excluded from
    windows) and set `program_creators.window_confident=false`. `deltaBoard` then sources that
    pair's window from `source='live'` rows ONLY — so it reads warming-up until the cron
    accumulates real dailies (self-resolving, no backfill→anchor jump). Kiera (~47%) lands here.
  - `latest==0` → **irreconcilable** (reported, not forced).
  The repull reports per-creator capture%, method, and the warming-up list.
- **The guard (shipped here), schema + query + cron:** additive nullable columns
  `snapshots.source` (live | backfill | anchor) and `program_creators.window_confident`
  (migration `0003`); `deltaBoard`'s `elig` CTE excludes `anchor` rows and applies
  `window_confident IS NOT FALSE OR source='live'`; `allTimeBoard` includes everything; the cron
  tags new rows `source='live'`. **No-op on current data** (no anchor rows / no false flags →
  identical results; proven by `scripts/test-leaderboard.ts` staying green). **Deviation from
  the brief's "cron sets window_confident=true on first daily":** the cron does NOT flip the flag
  — the `elig` predicate already counts live rows for low-capture pairs, so windows build purely
  from real dailies with zero one-day jump; flipping would re-admit the unreliable backfill.
- **Gated rollout.** Default dry-run (re-key plan, held list, per-creator OLD-vs-API-NEW table,
  per-key coverage, program reconciliation, capture/method report). `--apply` = identity
  unification only; `--apply --anchor` = additionally anchor + additive-shift + mark low-capture.
  Both transactional, logged to `sync_runs` (source `repull-alltime`). **Requires the real
  `SIDESHIFT_KEYS` + the master roster CSV**; with only the single key it resolves Allinmotion
  (all 25 already real-keyed, 100% capture) and leaves the rest absent.

**Why:** fixing the SOURCE (API lifetime totals) corrects all-time AND the missing creators in
one pass; the per-video CSV stays only as re-anchored recent-window shape, and the confidence
guard keeps a poorly-captured backfill from showing fake-precise windows.

## topic: sideshift-api — _2026-06_

Phase 0 probe (`scripts/probe-sideshift.mjs`) confirmed the real Sideshift API
against a live key. The brief's assumed endpoints were close but the specifics
matter, so they are pinned here:

- **Base URL:** `https://app.sideshift.app/api/v1` (the public API; note the
  `app.` host + `/api/v1` path. `app.sideshift.app/api/*` without `/v1` is the
  web app's internal API and wants a Firebase token — not for us.)
- **Auth:** header `x-api-key: <key>` (NOT `Authorization: Bearer`).
- **Identity (brief confirmed):** the stable creator id is a Firebase uid, exposed
  identically as `topCreators[].id`, `handles[].userId`, and `/creators[].id` —
  this is the auto-link key (`creators.external_id`).
- **Endpoints the adapter uses:**
  - `GET /programs?status=active` — paginated `{data, page, total, totalPages}`.
    Each program: `id, name, companyId, companyName, status, startsAt/endsAt`
    (unix **seconds**), plus aggregate `stats` and a `handles[]` registry.
  - `GET /creators?programId=X&limit=200` — paginated full roster (default page
    size 25): `{id, name, email, phone, profileImageUrl, campaigns[]}`, where
    `campaigns[].handles[]` are the per-program handles. → CRM + campaign_accounts.
  - `GET /analytics/overview?programId=X&topCreatorsLimit=1000` — `data.topCreators[]`
    = `{id, name, totalViews, totalPosts}`, the **per-creator lifetime totals** =
    snapshot rows. Only creators with activity appear (verified: Σ topCreators
    views == summary.totalViews exactly, so it's the complete metrics set).
- **Date range:** `/analytics/overview` takes `topCreatorsLimit` (creator count),
  not a date range. Date-range params return 200 but don't change the payload →
  totals are **lifetime**; windows come from snapshot subtraction (as the brief
  assumed). The `topCreatorsLimit` knob is the one simplification found.

**Why pinned:** the adapter (`lib/ingest/sideshift.ts`) is the only place that
talks to this API; everything else reads normalized data. If the API changes,
this entry + that file are the two things to update.

## topic: leaderboard-windows — _2026-06_

How the leaderboard derives its numbers. Verified against the live API + fixtures
(program `WDeIefXYKcb5SIeMLhst`), not assumed. Refines `topic: sideshift-api`.

- **Population — rank only creators who POSTED (vendor-confirmed, Daniel 2026-06):**
  the ranked set is exactly `topCreators[]` (== `summary.uniqueCreators`). NO filtering
  by `creators.approved` (that tracks approved contracts, == `summary.activeContracts`,
  not the metric grain) and NO roster-membership filter. Identity joins from `handles[]`
  by `userId`; metrics from `topCreators[]` by `id` (join key LOCKED, live-tested 10/10).
- **Full metric set:** the knob is `topCreatorsLimit` (not `limit`/`topN`, which are
  ignored). `=1000` returns all `summary.uniqueCreators`. The adapter throws if it gets
  fewer than `uniqueCreators`, so silent truncation can't slip through.
- **All-time = LIVE lifetime totals (vendor will fix repurposing, Daniel 2026-06):**
  accounts get **repurposed** across campaigns — old content deleted, warm account kept —
  so a per-(creator, campaign) *lifetime* total can DECREASE after a campaign ends,
  contaminating **all-time** boards (7d/30d are clean — active campaigns, no repurposing
  that soon). The vendor confirmed they will fix the carried-over stats on their end
  (timeline unknown). **Decision: do NOT build the all-time-freeze workaround.** All-time
  uses the **latest** `lifetime_views` per (creator, program), summed across a creator's
  programs by stable `external_id` (full history, live values). **TODO (remove when
  vendor ships the fix):** if contamination proves material before then, build a freeze
  fallback (`MAX(lifetime_views)` per program+creator) — our `snapshots` are immutable,
  so the historical data for it is already preserved with zero loss.
- **Orphan creators → UPSERT (decided):** a `topCreators` metric can reference a creator
  absent from the current `/creators` roster (a repurposed one). The pipeline upserts the
  creator from the metric's `id`+`name` (already in `lib/ingest/sync.ts`) rather than
  skipping, so the posted-content population above is fully ranked. The `sync_runs`
  "views decreased" warning remains the erosion signal.

- **Window qualification is PER-PROGRAM (recorded choice):** a program contributes to an
  N-day window only if it individually has ≥ N days of snapshot history; warm-up + `asOf`
  + `daysOfHistory` derive from that same qualifying set, never a global min/max. Known
  gap: a creator active across two *disjoint young* campaigns (each < N days) sees the
  overall N-day board as warming up rather than stitched across campaigns — accepted.
- **Deltas floored at 0:** a 7d/30d window decrease never shows on the board
  (`greatest(delta, 0)`). The erosion signal is `sync_runs.warnings` (views_decreased),
  not the board. Tie ranking is **views-only** (equal views share a rank; `posts`/`name`
  set display order only). Delta baseline is the snapshot **at/before** `latest − N`
  (≤ ~1 day bias with daily snapshots) — accepted, no change.

**Why:** these are the difference between a correct board and a plausible-but-wrong one.
All of it lives ONLY in `lib/queries/leaderboard.ts`, proven by a committed, re-runnable
test (`scripts/test-leaderboard.ts`, CI job `leaderboard-test`). _Supersedes the earlier
all-time-freeze plan, dropped after the vendor confirmed an upstream fix._

## topic: leaderboard-access — _2026-06_

The leaderboard (`/leaderboard`, → `leaderboard.vocreations.com`) launched with
**per-creator magic-link auth (Supabase Auth)**, not a shared password.

- **Auth:** Supabase Auth, **magic links only** for launch (Google OAuth deferred —
  needs a Google Cloud client; follow-up). `lib/supabase/*` handles sessions; session
  refresh runs in `middleware.ts` for `/leaderboard` + `/auth` only.
- **Identity → data:** `session.email → creators.email → creator_id` (case-insensitive,
  `lib/queries/creator-access.ts`). All board data still comes from Drizzle keyed off
  the resolved creator — **no Supabase RLS** (Supabase is auth-only; our `creators`
  table is the authz source).
- **Access model:** a recognized creator sees the **overall** board + only the
  campaigns they're on (`program_creators`); the switcher lists only their campaigns;
  an unknown/unauthorized campaign param silently falls back to overall (enforced
  server-side in `page.tsx` against `getCreatorPrograms(creator.id)`, not the UI).
- **Overall-board cross-creator visibility is INTENDED (decided):** the overall board
  shows every creator's name + aggregate views across all campaigns to any recognized
  creator. This is by design (a shared agency board), not a leak — recorded so it's a
  conscious choice.
- **Alt emails are login-eligible (decided):** `creators.alt_email` (nullable, additive
  migration `0001`). `getCreatorByEmail` matches `email` OR `alt_email` (case-insensitive,
  input trimmed). The seed maps `email_primary → email`, `email_alt → alt_email`.
- **Open-redirect guard:** `/auth/callback` accepts only same-origin LOCAL `next` paths
  (must start with `/`, not `//` or `/\`); anything else falls back to `/leaderboard`.
- **Verification caveats (carry forward):**
  (a) The cross-campaign tamper defense (`page.tsx` resolves `c` only against the
  creator's own `getCreatorPrograms`) was verified by **code-path equivalence** — prod
  currently has a single active program, so there's no second campaign to tamper toward.
  **Re-verify with real data when a second campaign goes live.**
  (b) F1's **success-path** redirect branch (valid code → `${origin}${next}`) is exercised
  only after a real magic-link round-trip, which needs the SMTP cutover. **Pending the
  cutover round-trip test.**
- **YOU highlight** renders on both the list (ranks 4+) and the podium (top-3 card carries
  a YOU badge + teal treatment) — the motivational hook must be visible at launch.
- **Host rewrite for the subdomain:** `leaderboard.vocreations.com` rewrites any
  non-`/leaderboard`, non-`/auth` path to `/leaderboard` (in `middleware.ts`) — without
  it the subdomain root serves the marketing homepage. Uses the same
  `request.nextUrl.hostname` pattern as the www-redirect (only exercisable in production;
  `next dev` ignores a spoofed Host header). **VERIFIED in prod 2026-06-08** (commit
  `58b2f21`, DNS = CNAME → vercel-dns): `/` → 307 `/leaderboard/login`; `/about` → 307
  `/leaderboard/login` (rewritten, not the marketing page); `/auth/callback` → 307
  `/leaderboard/login?error=link` (the `?error=link` proves the callback route ran, i.e.
  `/auth` is NOT rewritten); apex `vocreations.com/` still 200 (marketing intact).
- **Staff access = Google OAuth + allow-list (decided):** agency staff sign in with Google
  (Supabase Google provider) and get the FULL dashboard — overall + ALL campaign boards,
  switcher unscoped, "staff view" badge, no YOU (staff aren't ranked). Allow-list is
  `STAFF_EMAILS` (comma-separated) OR `STAFF_EMAIL_DOMAINS` (default `vocreations.com`; set
  to `""` to disable domain matching), checked in `isStaffEmail()` before creator resolution.
  (Note: `@mohios.com` is NOT staff-by-domain — add such addresses to `STAFF_EMAILS`.)
  Non-staff unknown emails still get
  the directed screen. The magic-link + OAuth flows share `/auth/callback` (PKCE). **This
  same Google client is the planned auth for the Phase 4 CRM.**
- **Unknown email → directed screen (not a dead end):** "We don't recognize this email
  yet — DM Danny on Slack with the email you want to use." No data shown.
- **Seeding:** `scripts/seed-creator-emails.mjs` loads `creators.email` from a CSV
  (matches by Sideshift `external_id` / handle / name; dry-run by default).
- `noindex` (layout `robots`), standalone (no marketing nav).

**Why:** logging in as themselves is both the gate and the personalization (the "YOU"
row). Supersedes the interim shared-password / overall-board-only plan. **Supersedes
the old `Phase 5` "creator auth" step — pulled forward into launch.**

## topic: leaderboard-backfill — _2026-06_

Backfilled 7 months of history (2025-11-10 → 2026-06-07) so the 7d/30d boards render
real rankings instead of "warming up" (live snapshots only started 2026-06-07).
Tool: `scripts/backfill-snapshots.mjs` (dry-run by default; `--apply` writes).

- **Source data:** a per-brand CSV export (`backfill-input.csv`, 27 brands × 78 creators,
  brand-grain) + `handles-by-campaign.csv`. Gitignored (PII) — never committed.
- **Append-only:** `insert … on conflict (snapshot_date, program_id, creator_id) do
  nothing`. The live cron's rows are authoritative; the CSV only fills history before them.
- **Brand → program:** reuse an existing program by name; else create (`source='backfill'`,
  `status='ended'`). The 27 backfill brands were all net-new (Allinmotion, the only live
  program, was NOT in this export — its history is a separate follow-up backfill).
- **One human = one creator_id (condition A):** before creating, each backfill creator is
  matched to `active-creators-consolidated.csv` (the master roster) by normalized name; on
  match the row uses the master's **canonical name** so the email seed converges on it
  later (emails arrive via the seed, not here). 67/77 matched the master, 10 net-new
  (tagged in `creators.notes`; 4 are `Ghost: @handle` unattributed accounts).
- Also writes `program_creators` (participation, so the per-creator switcher works) and
  enriches `campaign_accounts` from the handles file.
- **Connection:** uses the DIRECT connection (`POSTGRES_URL_NON_POOLING`), not the
  transaction pooler — the pooler closes long multi-statement transactions; inserts are
  batched (chunks of 500) to keep it short.
- **Applied:** 27 programs, 77 creators, +714 campaign_accounts, 15,682 snapshots.
  Verified 5/5 spot-check (CSV lifetime == DB). **No-seam reconciliation (backfill latest
  ≈ live) is deferred to the Allinmotion follow-up** (disjoint datasets until then).

## topic: payments — _2026-06_

Removed the website checkout (`app/mentorship/enroll/` page and `app/api/checkout/`
route) and the Google Sheets logging in the Stripe webhook (`logToSheet`,
`GOOGLE_SHEET_WEBHOOK`).

**Why:** mentorship is no longer sold through the website — sales go via direct
Stripe payment links sent to buyers. Payment visibility is handled by Slack
notifications alone, so the Sheets path and the on-site checkout were dead weight.
The webhook (`app/api/stripe-webhook/route.js`) stays, posting to Slack only.
`STRIPE_PRICE_FULL` / `STRIPE_PRICE_PLAN` / `GOOGLE_SHEET_WEBHOOK` are now unused
in Vercel (safe to delete).

## topic: marketing-2026-06 — _2026-06_

Shipped a marketing refresh. Supersedes the previous framing.

- **Guarantee** (homepage): now "1,000,000 organic views minimum, or 50% of your
  fee back" — replaces the old "3M+ view baselines" language. (Note: `/creators`
  still references "3M+"; left as-is, not yet reconciled.)
- **Mentorship:** reframed as a 4-month path toward $10–15K/month, replacing the
  old "two months / $3–5K" framing.
- **New routes:** `/daniel`, `/danny`, `/thienvu` (conference/QR landings,
  `noindex`, standalone — no Nav/Footer), plus `/pre-call` and `/refund-policy`.

**Why:** stronger, more concrete positioning and dedicated conversion surfaces for
in-person/QR traffic. These are LIVE on `main` (an earlier SITE.md draft described
them as "not yet live" — that was stale and has been corrected).

## topic: leaderboard-trigger — _2026-06_

The `/campaigns/leaderboard` snapshot is built by an Apps Script on its **own**
time-driven trigger (06:30 daily), fully decoupled from the existing `syncActive()`
digest — installed as a separate trigger, not added inside `syncActive()`.

**Why:** a leaderboard failure must not be able to take down the daily Slack/Discord
campaign digest. Independent triggers isolate the blast radius. Sideshift API keys
stay in Apps Script; Vercel only knows the Web App URL + page password.

## topic: leaderboard — _2026-06_

Removed the creator leaderboard entirely: deleted `app/campaigns/leaderboard/`, the
basic-auth gate in `middleware.ts`, and the `LEADERBOARD_DATA_URL` /
`LEADERBOARD_PASSWORD` env vars (also removed from Vercel). **Supersedes
`topic: leaderboard-trigger`.**

**Why:** the V1 implementation wasn't good enough and is being rebuilt from scratch.
Removed now so the rebuild starts clean rather than extending dead code. The
out-of-repo Apps Script reference copy (`apps-script/campaign-tracker-v2.gs`) is
left in place because the same script still serves the daily campaign digest; its
leaderboard functions are dormant until the rebuild decides what to reuse.

## topic: canonical-domain — _2026-04_

Made **non-www** (`vocreations.com`) the canonical/primary domain; `www` now
308-redirects to it (previously reversed, with a 307). Added `middleware.ts` to
enforce the redirect and strip tracking query params (`?wtime=`, `?trakyo_id=`)
that created duplicate URLs. Added Squarespace legacy-URL redirects in
`next.config.mjs`.

**Why:** GSC flagged duplicate-without-canonical and 404 issues from the old
Squarespace site. Full SEO history: [../SEO-WORK-DIARY.md](../SEO-WORK-DIARY.md).

## topic: showcase-video — _(convention)_

Inline showcase `<video>` blocks always use `src={`${v.src}#t=0.1`}` plus
`playsInline muted loop preload="metadata"`, with `onMouseLeave` resetting
`currentTime = 0.1`.

**Why:** the `#t=0.1` media fragment forces iOS Safari to render the frame at 0.1s
as a thumbnail instead of a black box — no separate poster image needed. Reference:
`app/page.tsx`. Keep all raw `<video>` blocks identical.

## topic: content-assets — _2026-06_

Binary/internal assets under `content/` are gitignored (`*.png/jpg/jpeg/webp`
and `content/UGC Trackr/`); only `content/*.md` notes are tracked. The assets
(LinkedIn banners, source QR/photo files, and the "UGC Trackr" brief +
screenshots) live in Google Drive instead.

**Why:** none are referenced by the site (only `public/` is served; the QR/photo
sources are already duplicated under `public/`). Committing ~15MB of unreferenced
binaries would bloat git history permanently. The UGC Trackr brief is for a
separate project (`voc-trackr-internal` → `trackr.vocreations.com`) and, per the
brief itself, should not live in the marketing repo.

## topic: mercury-webhook — _2026-06_

Added `app/api/mercury-webhook/route.js`: Mercury bank `transaction.created`
events → Slack (#ka-ching, the same `SLACK_WEBHOOK_URL` as the Stripe webhook).
Posts **incoming payments only** (`amount > 0`). Parses Mercury's Events API
envelope (`resourceType` / `operationType` / `mergePatch`), NOT a `{type,data}`
shape. New env var: `MERCURY_WEBHOOK_SECRET`.

**Why:** the team wanted an "agency ka-ching" feed of incoming revenue alongside
the mentorship Stripe alerts. Signature is HMAC-SHA256 over `"<ts>.<body>"`
(`Mercury-Signature` header) with replay protection. Mercury has no test-event
feature, so the handler logs the full payload and falls back to a raw message on
an unexpected shape, to be refined from the first real event.

## topic: deploy — _2026-06-17_ (org migration broke auto-deploy)

On **2026-06-12** the GitHub repo was transferred from the `mohios-nz` user to the
**`vo-creations`** org (`vo-creations/Vo-Creations`, repo id `1211008171`; the old
`mohios-nz/Vo-Creations` path now 301-redirects there). The transfer **broke
Vercel's git auto-deploy**: a repo moving orgs drops the Vercel GitHub App's
authorization, so pushes to `main` stopped triggering builds. PRs #28, #29, #30 all
merged to `main` but never shipped — the last git-triggered prod build was #26
(`3e9d54d`, 2026-06-12).

**Bridge:** #30 (about-page edit) was shipped on 2026-06-17 with a one-off
`vercel --prod` from clean `main` (deploy `dpl_G7V7Resv…`). This is the documented
exception, valid ONLY because git auto-deploy is down — see the caveat below.

**Still open (Danny-gated, dashboard-only):** the Vercel **project** still lives in
the `mohios` team (`vercel.com/mohios/vocreations`); the `vo-creations` Vercel
account is empty. To finish the migration and restore merge-to-deploy, either
**transfer** the project (mohios team → vo-creations account; keeps domain + env
vars + history) or **re-import** `vo-creations/Vo-Creations` into the vo-creations
account and re-add env vars + move the `vocreations.com` domain. Either way,
reconnect the Vercel GitHub App to the `vo-creations` org. Until then, every deploy
needs a manual `vercel --prod`.

## topic: deploy — _2026-06_

Deploy by **merging to `main`**; Vercel's git integration builds and ships to
production. Do not deploy prod-only changes via `vercel deploy --prod` from a
branch and expect them to persist.

**Why:** production always resets to `main` on the next git deploy. A CLI/branch
deploy that was never merged silently reverted a live `/about` update when an
unrelated PR merged (recovered by cherry-picking the orphaned commit). Supersedes
the earlier "always deploy via CLI" practice.

## topic: docs-standard — _2026-06_

Adopted **website-build-rules v1**: `CLAUDE.md` router (with the embedded version
marker), `docs/SITE.md` (present-tense wiring, points at `app/` + `.env.example`,
does not enumerate routes/env), this file, and `scripts/docs-check.mjs` +
`.github/workflows/docs-check.yml` (env-sync, dead-links, version-skew).

**Why:** single source of truth for docs across website repos; the version-skew
check replaces the previous hand-rolled "known-broken 30-day expiry" check.
`build.yml` (runs `next build` on PRs) is kept separately, outside the standard.

## topic: agency-only-redesign — _2026-07-30_

Built on branch `redesign/agency-only` (not yet merged to `main`): dropped the
mentorship enrollment funnel and reframed the site as agency-only, plus a visual
refresh. Deleted `app/mentorship/` and `app/pre-call/` (and their nav/footer/
sitemap links); remaining "mentorship" copy on `app/page.tsx`, `app/about/page.tsx`,
`app/layout.tsx`, `app/creators/page.tsx`/`layout.tsx`, and
`app/campaigns/maxxd/page.tsx` was softened to "in-house training program"
language. Visually: a floating pill-style `Nav.tsx`, an Instrument Serif italic
accent font on key headline words, a redesigned homepage hero (kicker badge,
hex-texture background, "Trusted by" client strip), and the "Results" section
reframed as "Case Studies."

**Why:** mentorship was sold as a standalone enrollment product (`topic:
marketing-2026-06`); this removes that funnel entirely and repositions the company
as agency-only, with training framed as an internal differentiator rather than
something visitors buy into directly. Supersedes the mentorship-funnel parts of
`marketing-2026-06` (the `/pre-call` route and mentorship framing); the guarantee
copy and `/daniel`/`/danny`/`/thienvu` landings from that entry are unaffected.
No Stripe/payment wiring changed (`topic: payments` still holds) — the removed
pages had no payment links.

## topic: single-page-site — _2026-07-30_

Built on branch `redesign/agency-only` (not yet merged to `main`): collapsed
`/about`, `/creators`, and `/roi` into `app/page.tsx` as homepage sections
(`good-marketing.co`-style — nav shows only a few anchors, the page itself
has more scrollable sections than the nav lists). `/blog` (and its only post,
`/blog/text-on-screen-ugc`) is deleted outright, not merged; the user doesn't
maintain it. `next.config.mjs` `redirects()` sends the four old paths to their
new homes permanently: `/about` → `/#team`, `/creators` → `/#creators`, `/roi`
→ `/`, `/blog` and `/blog/*` → `/`.

- **Deduped, not concatenated.** About, Creators, and ROI each had their own
  near-identical "market stats" block (`marketStats`/`marketStats2`, UGC-spend
  figures) and Creators + ROI both had the same budget-calculator
  implementation. The merged homepage keeps exactly one of each — sourced from
  ROI's copy/styling, since the task named ROI as the source for both. About's
  "Our Network" video grid was also dropped as a duplicate: it showcased the
  same 4 posts (same view counts) as the homepage's existing "Content that
  goes viral" section, just with less data (no likes/engagement). Only About's
  founder-story video block (YouTube + 3 vertical clips) was merged, as
  `#our-story`-equivalent content ahead of "How it works."
- **Not everything on About came over.** The task named exactly three About
  sections to merge (story/video, differentiators, team); the "UGC + Paid Ads"
  comparison block wasn't on that list and was left behind when the page was
  deleted, not merged.
- **New anchors:** `#creators` (roster grid) and `#team` (founders) placed
  right after `#results` (Case Studies) — "see the case studies" → "meet the
  creators and founders who made them." Market stats + calculator sit between
  "Our Format" and "Pricing" — market education and ROI math before the price
  ask, same funnel position they held on the standalone ROI page.
- **Nav trimmed to match good-marketing.co's pattern.** `components/Nav.tsx`
  now lists exactly 3 anchors (Case Studies, Our Team, FAQ's) plus the Book a
  Call CTA; Creators and the market/calculator content are reachable by
  scrolling but not linked from nav, by design. `components/Footer.tsx`'s
  links now point at `/#team` and `/#creators`; the Blog link was removed.
- **Orphaned components deleted alongside `/blog`:** all of `components/blog/`
  (17 files + `hooks/`) — nothing outside `app/blog/` imported any of them,
  confirmed by grep before deletion. `components/VideoPlaceholder.tsx`,
  `AnimateIn.tsx`, `InstagramEmbed.tsx`, and `WistiaEmbed.tsx` are also unused
  repo-wide but predate this change (not orphaned *by* this merge), so they
  were left alone rather than swept up as unrelated cleanup.
- `app/sitemap.ts` now lists only the homepage; `/about`, `/creators`, `/roi`,
  and both `/blog` entries removed since those routes no longer exist.
  `docs/SITE.md`'s Routes section never enumerated these pages (it only calls
  out non-obvious wiring), so nothing there needed updating.

## topic: single-page-site — _2026-07-31_

Follow-up on branch `redesign/agency-only` (still not merged): removed the
`#creators` roster-grid section and the standalone `#pricing` section from
the homepage (pricing folded into a new FAQ item, "What's the investment?",
right after the existing creator-count FAQ). Rebuilt the `#team` section to
a good-marketing.co-style card (large photo, name + verified-badge icon,
location + pin icon, bold-italic accent stat line, plain detail line) with
real bios; the earlier "Co-Founder" title field is dropped, not part of
this card format.

- **`id="creators"` no longer exists.** `components/Footer.tsx`'s "Creators"
  link (`/#creators`) is removed, and `next.config.mjs`'s `/creators`
  redirect now points at `/` instead of the now-dead `/#creators` anchor —
  same pattern as `/roi`'s redirect. `#team` and `#faq` anchors are
  unaffected; `id="pricing"` was never set, so no redirect referenced it.

## topic: single-page-site — _2026-07-31 (hero + fonts)_

Second follow-up on branch `redesign/agency-only` (still not merged): deleted
the "Our Story" section (About's founder video block, merged into the
homepage two sessions ago) entirely — no replacement, no anchor pointed at
it.

- **Hero is intentionally monochrome, scoped to that one `<section>`.**
  Black background, white text, no amber — kicker pill, the "build" accent
  word, and both CTA buttons are white/black/gray only. This is a one-off
  exception to the site's light/amber theme (`topic: agency-only-redesign`),
  not a token change: `tailwind.config.ts`'s `bg`/`text`/`accent` tokens are
  untouched, the rest of the page still reads off them. Also dropped the
  `.bg-hex` texture and the amber radial-gradient glow from the hero (both
  were amber-tinted); the class itself stays in `globals.css` for reuse
  elsewhere, unused, not deleted. Added "make them remember." as a
  small-caps kicker line above the pill badge, matching the treatment
  already used in Nav/Footer.
- **New display font: Bricolage Grotesque** (`next/font/google`,
  `--font-bricolage`), wired as `tailwind.config.ts` `fontFamily.display`.
  Applied to the hero `<h1>` and every major section `<h2>` sitewide
  (`app/page.tsx` and `app/refund-policy/page.tsx`, matched by their shared
  `text-[clamp(24px,3.5vw,36px)] font-extrabold tracking-tight` class).
  Inter (`topic` two entries up) stays the body font everywhere.
- **Hero stat "100+ Trained creators" → "500+."** Grepped the repo for other
  aggregate creator-count claims first — the only other one
  ("From 3 minimum-wage jobs to 100+ creators...") lived in the now-deleted
  Story section, so no separate edit was needed. Individual per-person
  stats (Daniel's/Thienvu's personal view counts) are unrelated and
  untouched.
- **"Trusted by" is now a marquee**, using the `scroll` keyframe /
  `animate-scroll` utility that already existed in `tailwind.config.ts`
  unused. The logo list is duplicated once in the DOM (`[...trustedBrands,
  ...trustedBrands]`) for a seamless `translateX(-50%)` loop.
  **No real client logo files exist anywhere in the repo** (checked
  `public/` and `design/`) — this still renders the bold-text placeholder
  treatment, just animated. Real logo files need to land in `public/logos/`
  before this is done; a `TODO` comment above `trustedBrands` in
  `app/page.tsx` flags this at the code site.

## topic: in-house-positioning — _2026-07-31_

On branch `redesign/agency-only` (still not merged): reframed the core
pitch from "outside UGC agency" to "your embedded in-house UGC program."
Three spots updated: hero headline ("We're not an agency. We're your
in-house UGC program.", accent-italic treatment moved from "build" to
"in-house UGC program."), hero subheading ("...We run as an extension of
your team, not an outside vendor."), and the footer brand tagline ("Your
in-house UGC program, without the overhead.") — the old tagline's "UGC
agency that trains its own creators" line is gone along with it.

Also removed the footer's social icon row (TikTok/Instagram/YouTube/X)
entirely per direct request — brand mark, tagline, Links column, and CTA
column are otherwise unchanged.

- **Not a full sweep — flagged, not fixed, by design.** The user asked to
  scan `app/page.tsx` for other "agency"-framed headline copy and report
  back rather than have it rewritten wholesale. Found one direct conflict:
  the Team section's subtext still reads "Proven creators, turned **agency**
  owners" (`id="team"`, right under "Small team. Senior operators.") —
  left as-is, flagged for a decision.
- **Also flagged (out of the requested file scope, so untouched):**
  `app/layout.tsx`'s SEO surface repeats the old "UGC agency that trains its
  own creators" / "builds its own creator supply chain" framing four times —
  `metadata.description`, `openGraph.description`, `twitter.description`,
  and `organizationJsonLd.description`. None of these render on-page, but
  they'll surface in Google results and social-share previews, now out of
  step with the new hero copy. The `sameAs` social-profile URLs in
  `organizationJsonLd` are untouched on purpose — that's structured data
  about the company's social presence, a different concern from the visible
  footer icon row that was actually asked to be removed.

## topic: agency-only-redesign — _2026-07-31 (theme reverted to dark)_

The light-theme flip (this same topic, earlier entry) is reversed. Branch
`redesign/agency-only` (still not merged) is back to the original dark
palette: `tailwind.config.ts`'s `bg`/`text`/`border` tokens restored to
their pre-flip hex values (`bg.DEFAULT #0F0D0B`, `text.DEFAULT #F5EDE3`,
etc.); `accent` (amber) was never touched either direction.
`globals.css`'s scrollbar track/thumb, `::selection`, and the `.bg-hex`
texture stroke opacity are reverted to their dark-calibrated values too.

- **The `text-bg`/`text-text` button-contrast trick flips with the theme,
  by design — reverted along with it.** Buttons need dark text on the
  amber accent background regardless of theme; which *token* is dark
  depends on which theme is active. Light theme: `bg.DEFAULT` is white, so
  buttons used `text-text` (dark in light theme). Dark theme:
  `bg.DEFAULT` is near-black again, so buttons revert to `text-bg` — the
  original trick. All 6 call sites (`Nav`, `Footer`, `CTABlock`,
  `SaaStrLanding`, `campaigns/maxxd`, `refund-policy`) flipped back.
  Same logic for the handful of hardcoded `black/opacity` chrome utilities
  (nav pill hovers, secondary-button outlines) that were flipped to
  `white/opacity` for the light theme — reverted to black, EXCEPT the
  video-thumbnail overlays (`bg-black/50` badges, `from-black/85`
  gradients, embed play-button scrims), which were correctly never touched
  in either direction — those stay dark regardless of page theme by
  design.
- **The hero no longer hardcodes `bg-black`.** With the page dark again,
  `bg-bg` (`#0F0D0B`) is close enough to true black that the hero's own
  background override was redundant and looked like a seam at the section
  boundary. Swapped to the `bg-bg` token so it's pixel-identical to every
  other section's background. Same for every hero element that was neutral
  (not fighting amber) — kicker pill border/text, tagline, headline base
  color, subheading, stat dividers/numbers/labels — all switched from
  hardcoded `white/opacity` back to the normal `border-border` /
  `text-text` / `text-text-secondary` / `text-text-dim` tokens, so the hero
  reads as "just another section" rather than a separate design. What
  stays hardcoded, deliberately: the kicker dot (`bg-white`, since the
  token equivalent would be amber), the headline's emphasized clause
  (`text-text-secondary`, replacing what would otherwise be an amber
  span), and both CTA buttons (`bg-white text-black` primary, bold
  `border-white` outline secondary) — those are the actual "no amber in
  the hero" requirement from two sessions ago, preserved as-is.

## topic: trusted-by-logos — _2026-07-31_

Wired real client logos into the homepage's "Trusted by" marquee
(`app/page.tsx`), replacing the bold-text placeholder from the prior
session. 9 files landed in `public/logos/`: `aonic.jpg`, `blackbox.png`,
`causes.png`, `codedex.jpg`, `dubbing.png`, `fable.png`, `kicker.png`,
`liftoff.jpeg`, `makon1.png` — filenames matched what was specified
exactly, no discrepancies. (They were actually dropped in a `logos/`
folder at the repo root, not `public/logos/`; moved before wiring, since
only `public/` is served statically.)

- **Each logo sits in its own `bg-white rounded-xl` chip** (not a bare
  `<Image>`), because several of the source files have an opaque
  white/light background baked in rather than transparency — chipping
  every logo the same way, even the ones that would've floated free on
  transparent backgrounds, keeps all 9 visually consistent instead of some
  showing an awkward box and others not.
- Marquee mechanics (duplicate list once, `animate-scroll`,
  `overflow-hidden` wrapper) are unchanged from the placeholder version —
  just swapped `<span>{name}</span>` for the chip + `<Image>`.

## topic: agency-only-redesign — _2026-07-31 (monochrome text, moody bg, team/case-study polish)_

On branch `redesign/agency-only` (still not merged):

- **Amber removed from all TEXT color, buttons untouched.** Swept
  `components/Label.tsx`, `components/Nav.tsx`, `components/Footer.tsx`,
  and every `text-accent` in `app/page.tsx` individually — headline
  highlight words (`viral`, `Ever.`, `marketing budgets`, `impact.`) had
  their accent `<span>` removed outright rather than recolored, since
  the whole headline is already `font-extrabold` and an inline color was
  the only differentiator; stat numbers/badges/checkmarks switched to
  `text-text` (bright) so they still read as emphasized via brightness,
  not color. `components/ResultCard.tsx`'s own `text-accent` (the big
  view-count number, the decorative quote mark) was deliberately **not**
  touched — the task scoped the systematic sweep to `app/page.tsx` and
  `Nav.tsx`; flagged for a decision rather than assumed in scope.
- **Subtle warm-dark gradient, body-level.** `globals.css`'s `body` rule
  gained two low-alpha (`0.07`–`0.08`) maroon `radial-gradient`s pinned to
  opposite corners via `background-attachment: fixed`, layered under the
  existing `bg-bg` solid color. Intentionally applied page-wide rather than
  hero-only — the hero was just unified with the rest of the page's
  background in the prior session, so a hero-only gradient would have
  recreated the "separate box" problem that fix solved.
- **Team section:** heading → "Proven Viral Creators", subtitle line
  removed entirely (was "Proven creators, turned agency owners" —
  conflicted with the in-house-positioning work anyway, since it called
  Vo Creations an "agency"). Both members now show a "Co-Founder" tag
  (hardcoded once in JSX, not duplicated per-record — both say the exact
  same thing). Thienvu's credential line → "Founder of Vo Creations
  Mentorship".
- **Thienvu's team photo is blurry because the source file is
  160×160px** (`public/videos/team-thienvu.jpg`) — Daniel's is 600×600px.
  Confirmed via `file`/`sips`, and confirmed there's no CSS blur filter or
  object-fit difference between the two `<Image>` calls (identical code).
  Needs a higher-resolution source file; not something fixable in code.
- **Case study logos**, `ResultCard.tsx`: new optional `logo` prop, reused
  the same white-chip treatment as the "Trusted by" marquee for the same
  reason (source files have opaque light backgrounds). Wired the 4 that
  exist: `fable.png`, `codedex.jpg`, `blackbox.png`, `makon1.png`.
- **Video showcase → horizontal scroll, not a marquee.** Unlike "Trusted
  by," these videos need hover-to-play / tap-to-unmute, which a
  continuously-moving carousel would fight with — used
  `overflow-x-auto snap-x snap-mandatory` instead (manual, user-driven).
  Cards are fixed-width and `shrink-0`, so any number of future videos
  just extends the scroll area — no redesign needed to add a 5th, 10th, etc.
- **Footer's dangling "Links" column** (previously just a stale `/#about`
  link) repopulated with the same 3 anchors as the main nav (Case Studies /
  Our Team / FAQ's) rather than deleted — gives the column real utility
  instead of leaving a visibly empty grid cell.

## topic: agency-only-redesign — _2026-07-31 (follow-through: photo, amber sweep, logos, carousel)_

Four corrections on branch `redesign/agency-only` (still not merged), after
the prior session's pass on the same items didn't fully land.

- **Thienvu's team photo, re-confirmed as a source-file problem, not code.**
  `public/videos/team-thienvu.jpg` is 160×160px / 5.8KB (`file` + `sips`);
  `team-daniel.jpg` is 600×600px / 88KB. Both render through the exact same
  single `<Image fill className="object-cover" />` call inside one
  `team.map()` — no per-person branching, no `quality` prop, no filter, no
  transform. At the card's rendered size a 160px source has to upscale
  ~2–2.5x, which is the blur. Needs a higher-resolution source file; still
  not something fixable in code, confirmed a second time.
- **Amber-text sweep widened past `app/page.tsx`/`Nav.tsx`.** This time
  `components/ResultCard.tsx` (explicitly flagged last round, now fixed):
  the big view-count number, the decorative quote mark, and mini-stat
  values all switched `text-accent` → `text-text`. Also fixed for sitewide
  consistency: `app/refund-policy/page.tsx` (7 spots — headline highlight,
  4× numbered-step badges, a callout kicker, the contact-email link, the
  "Agreement" card heading) and `components/SaaStrLanding.tsx` (the SaaStr
  badge kicker on the `/daniel`/`/danny`/`/thienvu` QR pages). Left alone,
  deliberately: `app/campaigns/maxxd/**` (7 spots) — a separate internal
  client-dashboard tool with its own established accent-heavy stat
  aesthetic (`font-mono` stat displays, chart line color), never part of
  this redesign's scope; and `components/VideoPlaceholder.tsx` — confirmed
  dead code, imported nowhere. `border-accent`/`border-border-accent` was
  left everywhere it appears — borders, not text, and the task explicitly
  allowed keeping those.
- **Marquee logo chip wrapper removed.** The `bg-white rounded-xl` chip
  added last round is gone; each logo now renders bare via `<Image
  className="h-14 w-auto object-contain" />` at a visibly larger, uniform
  height. Several source files (Fable, Aonic, Dubbing AI, Kicker, Causes,
  Liftoff) still show their own baked-in light background — that's the
  source pixels, not a wrapper we're adding, and expected per the brief.
- **Video showcase carousel: root-caused why it looked static.** The
  `overflow-x-auto`/`snap-x` classes were already present, but at
  `w-[240px]` per card, 4 cards fit entirely inside the `max-w-[1100px]`
  section on any normal desktop viewport (996px of content in ~1052px of
  space) — nothing ever overflowed, so there was nothing to scroll.
  Widened cards to `w-[260px] sm:w-[300px]` (now ~1248px of content vs.
  ~1052px available, guaranteeing overflow and an edge peek even with
  only today's 4 videos) and added a `.scrollbar-hide` utility to
  `globals.css` (no Tailwind scrollbar plugin installed) — the
  scrollbar-hiding requirement from the brief had been missed entirely
  the first time around.

## topic: agency-only-redesign — _2026-07-31 (buttons monochrome, real logo, four sections cut)_

Branch `redesign/agency-only` (still not merged):

- **Every amber-background button, sitewide, converted to the hero's
  white-bg/black-text style** (dropping the `from-accent to-[#E08A1E]`
  gradient in favor of plain white — no gradient needed once it's
  monochrome). Found by grepping for `bg-accent`/the gradient pattern and
  filtering to actual buttons vs. incidental low-opacity accent tints
  (card/callout backgrounds, the quote bar in `ResultCard`, Nav's inert
  active-link pill) — tints were left alone, only real CTAs changed.
  6 buttons total: Nav "Book a call," Footer "make them remember,"
  `CTABlock`'s default "Apply for a campaign slot," the same button
  duplicated in `refund-policy` and `campaigns/maxxd`, and
  `SaaStrLanding`'s CTA on the `/daniel`/`/danny`/`/thienvu` pages.
  Unlike the text-color sweep, no file was carved out here — the brief's
  wording ("every ... button sitewide") didn't leave room for treating
  `campaigns/maxxd` as a separate product this time.
- **Footer brand mark is now the real logo**, not a "V" in a circle.
  `public/VoCreations Logo.webp` renamed to `public/vocreations-logo.webp`
  (URL-safe, no encoding needed) — which meant also fixing
  `organizationJsonLd.logo` in `app/layout.tsx`, the only other reference
  to the old filename, or the JSON-LD would've pointed at a 404.
- **Four sections deleted outright**, no replacement: "Our Format" (the
  talking-head comparison table), "What Makes Us Different" (the 01-04
  differentiators list), "The Market" (UGC-spend stat cards), and "Your
  Budget" (the influencer-cost calculator). All four were consecutive in
  the DOM, so removed as one contiguous block between "How It Works" and
  "Case Studies," leaving exactly one divider at the seam. Also removed:
  the now-dead `differentiators`/`marketStats`/`marketStats2` data arrays,
  and the `budget`/`videos` `useState` pair plus every value derived from
  them (`influencerCost`, `vocCostPerVideo`, `savings`, `savingsPercent`)
  — none of it had any remaining reader once the calculator section was
  gone. Grepped after removal to confirm nothing else in the file
  referenced any of it.

## topic: agency-only-redesign — _2026-07-31 (nav logo/border, two-column hero)_

Branch `redesign/agency-only` (still not merged):

- **Nav brand mark** now reuses the same `/vocreations-logo.webp` +
  wordmark pattern already established in `Footer.tsx`, sized down for the
  smaller nav pill (32px vs. the footer's 40px). The "make them remember."
  tagline that used to sit under the wordmark is gone — it moved into the
  hero as the new H1 (below), so it wasn't lost, just relocated.
- **Nav pill border** flipped from the barely-visible `border-border`
  (dark theme's `rgba(255,255,255,0.06)`) to `border-white/20`, on both
  the desktop pill and the mobile dropdown, so the nav reads as a
  deliberately outlined pill rather than a borderless floating bar.
- **Hero rebuilt as a two-column layout** (good-marketing.co-style): copy
  left, floating video-preview cards right, collapsing to a single
  centered column below the `lg` breakpoint (the right column is
  `hidden lg:block`, not resized down — floating overlapping cards don't
  translate to narrow screens, and the same videos are already visible
  in the "Content that goes viral" carousel further down, so nothing is
  lost on mobile).
  - The old H1 ("We're not an agency...") is gone. "make them remember."
    (previously a tiny Nav/Footer-style tagline) is now the actual H1,
    scaled up to hero size, keeping the same `[font-variant:small-caps]`
    treatment it always had. A second line, "Content that converts.," sits
    under it in the same size/weight but muted (`text-text-secondary`) —
    same subtle-distinction pattern used elsewhere for a headline's second
    clause, applied here to the whole second line instead of one word.
  - Subheading replaced outright with the single line specified: "Scale
    your B2C product with your own world-class in-house UGC program."
  - Applied `.bg-hex` to the hero background — it was defined in
    `globals.css` from an earlier session but never actually applied
    anywhere; confirmed via grep before adding it.
  - Floating cards reuse `showcaseVideos[0]` and `[1]` (already defined
    further down the file for the video carousel) with the same
    hover-to-play/tap-to-unmute handlers as every other video on the page,
    plus a small eye-icon + view-count badge in the corner of each.

## topic: agency-only-redesign — _2026-07-31 (hero dimming bug fixed, reverted to centered)_

On branch `redesign/agency-only` (still not merged): the two-column hero
from the previous entry didn't work out and is reverted.

- **Root cause of the "everything looks dim" report:** `.bg-hex` (and its
  successor `.bg-dots`) carries a `mask-image` intended to fade a
  *decorative* layer at the edges. The two-column hero applied the class
  directly to the `<section>` that also held the actual headline/CTAs —
  `mask-image` masks the whole element's painted output, descendants
  included, not just its own `background-image`. Every piece of real
  content inherited that same edge-fade, reading as a semi-transparent
  film over everything. Fixed by moving the texture back onto its own
  `absolute inset-0 ... pointer-events-none` div, sitting behind the
  content in DOM order — the pattern this file used before the
  two-column experiment, and the only correct way to use a masked
  decorative layer. Left a comment at both the CSS rule and the JSX call
  site spelling out why, so this doesn't regress a third time.
- **Two-column layout reverted to the original centered single column.**
  No more `lg:grid-cols-2` split, no floating video-preview cards, no
  `hidden lg:block` right column. The copy changes from that session
  (headline "make them remember." / "Content that converts.," the new
  one-line subheading) are kept — only the *layout* and the side videos
  were the problem, not the words.
- **Texture redesigned while fixing the bug**, per the separate ask to
  move off good-marketing.co's exact hex pattern: replaced with a plain
  CSS `radial-gradient` dot grid (`.bg-dots`, 28px spacing, 8% white
  opacity, same edge-fade mask as before) — no SVG needed, no repeating
  geometric shape, distinct from a honeycomb.

## topic: agency-only-redesign — _2026-08-01 (hero type/alignment, logo background removal)_

Branch `redesign/agency-only` (still not merged):

- **Hero headline: dropped small-caps + the Bricolage display font,
  switched to normal sentence case in Inter at `font-extrabold` (800).**
  Small-caps at hero size on a heavy display font was reading blocky;
  small-caps stays reserved for the small tagline usage in Nav/Footer,
  where it originated. Headline is "Make them remember." / "Content that
  converts." now (was already this copy, just re-cased).
- **Hero reverted to left-aligned** (was centered): wrapped the content in
  a `max-w-[720px] mx-auto` column that self-centers as a block while
  everything inside it — kicker, headline, subhead, CTAs, and the stats
  row — is left-aligned (`items-start text-left`). Stats row moved off
  `text-center`/`mx-auto` to match the rest of the column.
- **Logo background removal**, `public/logos/`: no ImageMagick in this
  environment; installed Pillow + numpy via pip (neither was present) and
  wrote a from-scratch fuzzy-color-to-transparent implementation (distance
  from a sampled target color, with a soft ramp zone instead of a hard
  cutoff to avoid jagged edges), auto-cropped to content bounding box
  after stripping.
  - **First pass revealed a second problem the naive approach didn't
    catch**: several logos (Aonic, Causes, Fable, Makon AI) have a dark/
    black wordmark, not just a light background. Stripping only the
    background left black-on-near-black — invisible against the page.
    Fixed by also recoloring genuinely dark, low-saturation pixels
    (`sat < 0.30, val < 0.55`, HSV) to white — tuned iteratively by
    actually viewing composited before/after renders (dark page bg
    behind each processed logo) via the Read tool's image support, not
    just checking that the command exited 0. Threshold required real
    tuning: value-only cutoffs wiped out genuinely dark-but-saturated
    icon colors (Causes' green/blue rings, Makon's purple mascot);
    saturation-only cutoffs missed Dubbing AI's slightly-blue-tinted
    gray text (sat 0.26) and left Fable's rich-black text hollow-outlined
    (its "black" ink has sat 0.27, computed saturation being numerically
    unstable at near-zero brightness). The combined threshold works
    because in every affected asset, real icon colors sit at
    `val > 0.5` even when as vivid as `sat = 1.0`, while the problem
    text sits at `val < 0.4` regardless of its (often near-zero, noisy)
    saturation.
  - `kicker.png` was deliberately excluded from recoloring — its black
    text sits on the logo's own cream card, not on the page background,
    so lightening it would've broken it against its own card.
  - `aonic.jpg` and `codedex.jpg` came out as `.png` (alpha requires it);
    old `.jpg` originals deleted, all references updated (marquee array
    + the Codedex `ResultCard`, which had its own separate reference to
    the old filename).
  - `liftoff.jpeg` has a genuine diagonal gradient background, not a flat
    color — can't be color-keyed. Left as an opaque JPEG, wrapped in a
    small `bg-bg-elevated` chip in the marquee (`needsChip` flag on its
    `trustedBrands` entry) instead of forcing a bad key.
  - Every processed file verified by compositing onto the actual page
    background color and viewing the result, not just confirming the
    script ran without error.

## topic: agency-only-redesign — _2026-08-01 (hero left-align actually fixed, texture removed)_

Branch `redesign/agency-only` (still not merged). The previous entry's
left-align fix didn't actually take — root cause and a real fix this time.

- **Root cause: `mx-auto` on the hero's content wrapper.** The wrapper had
  `max-w-[720px] w-full mx-auto flex flex-col items-start text-left`.
  `items-start`/`text-left` correctly left-align each child *within* the
  wrapper, but `mx-auto` centers the wrapper itself as a block inside the
  section — on a wide viewport that puts a 720px column floating in the
  middle of the screen, which reads as "centered" regardless of what
  alignment is set inside it. Fix: dropped `mx-auto` (and the now-pointless
  `w-full`) entirely, so the wrapper is a plain block that starts at the
  section's own left padding edge, same as every other block element
  without auto margins.
- **`.bg-dots` removed from the hero and deleted from `globals.css`
  entirely** (grepped first — it had no other callers) — flat solid
  background, matching the Playkit.co reference, no texture at all.
- **Verified this time with a real headless browser, not just markup
  inspection.** No Playwright/Chromium was installed; installed both
  (`npx playwright install chromium`, plus the `playwright` npm package
  in a scratch dir outside the repo) and used actual
  `getBoundingClientRect()` calls against the running dev server to
  confirm the kicker pill, headline, subheading, and hero CTA all sit at
  `x=24px` (the viewport edge plus the section's own `px-6` padding) —
  not `x≈360px`, which is where they'd sit if still centered on a 1440px
  viewport. Confirmed at both a 1440px desktop and a 390px mobile
  viewport, and took real screenshots of both to visually confirm the
  result (readable, cleanly left-aligned, flat black background, no
  visible dot texture).
- **Headline weight/tracking already maxed out within the current type
  system, left as-is.** `tracking-tighter` is Tailwind's tightest
  built-in letter-spacing utility (tighter than the `tracking-tight` the
  brief suggested trying) and `font-extrabold` (800) is the heaviest
  weight actually loaded for Inter in `app/layout.tsx` — a heavier class
  would either be clamped to the same 800 by the browser or trigger
  synthetic/faux bolding, which tends to look worse, not better. Did not
  touch the site-wide `-webkit-text-stroke` on `.font-extrabold` in
  `globals.css` (a deliberate, established convention affecting every
  bold heading, not hero-specific) without being able to confirm removing
  it for just this headline would actually help.

## topic: agency-only-redesign — _2026-08-01 (hero inset shared with Nav, headline max-width)_

Branch `redesign/agency-only` (still not merged).

- **Hero's left edge now genuinely tracks the nav logo's left edge at
  every viewport width**, not just one hardcoded padding number. The nav
  bar's actual box model is non-trivial — `w-[calc(100%-24px)]
  max-w-[1100px]` on the fixed, transform-centered `<nav>`, plus a
  separate `px-5 md:px-6` on the inner pill — so a flat `px-6` on the
  hero (the previous "fix") only matched at one specific viewport width
  by coincidence, not by construction. Extracted `NAV_CONTAINER` and
  `NAV_INNER_PADDING` as exported constants from `components/Nav.tsx`
  (used by Nav's own JSX too, not just copied into it — genuinely one
  source of truth) and imported them into `app/page.tsx`'s hero wrapper:
  `${NAV_CONTAINER} mx-auto ${NAV_INNER_PADDING}` reproduces the nav's
  centering (via `mx-auto`, the natural-flow equivalent of the nav's
  fixed-position `left-1/2 -translate-x-1/2` trick) and left padding
  exactly. Verified with real `getBoundingClientRect()` calls at 1024px,
  1440px, and 1920px viewports — nav logo and hero content left edges
  land within 1px of each other at all three (the 1px is the nav pill's
  own border-width, imperceptible).
- **Headline gets its own `max-w-[720px]`**, separate from the wrapper's
  now-wider `max-w-[1100px]` (matching nav) — wraps at roughly
  half-to-two-thirds of the viewport as specified (measured ratios: 0.61
  at 1024px, 0.48 at 1440px, 0.36 at 1920px), instead of stretching the
  full container width.
- **Vertical nav-to-content gap** (147px, nav bottom to kicker pill top
  at 1440px) left unchanged — no real Playkit.co reference was available
  to calibrate against (see below), and the actual rendered screenshot
  reads as comfortably spaced, neither cramped nor excessive.
- **`playkit.co` does not resolve to a UGC/creator-marketing site.**
  Fetched it directly (via a headless Chromium instance installed this
  session — see the previous entry) expecting the "build your viral
  growth channel with tech ugc" hero referenced earlier in this thread;
  it's actually Subsplash, a church-management software company ("Grow
  your church every day of the week"). Flagged to the user rather than
  silently treating Subsplash's layout as if it were the intended
  reference, or silently proceeding without checking at all. The
  headline max-width ratio was satisfied using the explicit numeric
  target given directly in the request instead.

## topic: agency-only-redesign — _2026-08-01 (single-line headline, star badge, warm palette)_

Branch `redesign/agency-only` (still not merged).

- **Hero headline is now just "Make them remember."** — the "Content that
  converts." second line is gone. Removed the h1's `max-w-[720px]` cap
  entirely (it was sized for the old two-line phrase); a caught-in-review
  bug: `element.getClientRects().length` on a block element always
  returns `1` regardless of internal line wraps — it does not measure
  visual lines the way `Range.getClientRects()` over the text content
  does. Trusting that method first reported "1 line" when the headline
  was actually wrapping to two at 1440px; the screenshot was what caught
  it. Re-verified afterward with a corrected line-count helper (a `Range`
  over the element's text, rects deduped by rounded `top`) across six
  viewports: single line for both headline and subheading from 768px up,
  natural two/three-line wraps only at 390px and 320px — matching "one
  line unless it naturally wraps at smaller widths" as specified.
- **Subheading**: widened `max-w-[540px]` → `max-w-[760px]` so the full
  sentence fits on one line at typical desktop widths (confirmed single-
  line from 768px up) instead of wrapping at all; also wrapped "in-house"
  in a `whitespace-nowrap` span as a safeguard for whenever it does wrap
  narrower (confirmed intact through 320px).
- **Kicker badge**: text now title-case ("The Team Behind 1B+ Views"),
  flanked by a `✦` character on each side in place of the single dot
  indicator.
- **Palette warmed toward "cookies and cream."** `text.DEFAULT`
  `#F5EDE3` → `#F7F0DD` (the brief's first suggested value). Checked
  `bg.DEFAULT`/`card`/`elevated` first rather than assuming — all three
  already had R>G>B (warm-biased, not neutral/cool), consistent with the
  "Agency theme (amber)" origins — but nudged them slightly warmer anyway
  per the brief's "warm those slightly too" (`#0F0D0B`→`#120F0A`,
  `#1A1714`→`#1E1810`, `#241F1A`→`#2A2216`, `#0e0d0a`→`#110D08`) for a
  more deliberately rich near-black rather than an incidentally-warm one.
  `text.secondary`/`dim` were already warm and weren't called out
  specifically, so left unchanged.
  - Grepped for every hardcoded hex duplicating the old token values
    (Tailwind classes pick up config changes automatically; raw hex
    strings don't) and updated the ones that were background-matching,
    not independent style choices: `globals.css`'s scrollbar-track and
    `::selection` color, `InstagramEmbed.tsx`'s placeholder background,
    and the hollow-center fill on `ViewsChart.tsx`'s data points (in
    `campaigns/maxxd`, otherwise out of scope for style changes — this
    one hex was purely "match the page background," not a stylistic
    choice, so it needed to move with the token).
  - Verified sitewide via computed styles, not just the hero: Case
    Studies/Team/FAQ `h2` elements all resolve to `rgb(247, 240, 221)`
    (`#F7F0DD`), body background resolves to `rgb(18, 15, 10)`
    (`#120F0A`) — confirmed the token change actually propagates, not
    just assumed it from editing one file.

## topic: agency-only-redesign — _2026-08-01 (bg tokens desaturated, case-study card cleanup, Thienvu photo)_

Branch `redesign/agency-only` (still not merged).

- **`bg.*` tokens were reading as brown/orange, not near-black.** Root
  cause: the previous round's warming pass (`text: single-line headline,
  star badge, warm palette` above) nudged `bg.DEFAULT`/`card`/`elevated`/
  `subtle` warmer by eye without checking hue — turns out all four sat at
  ~hue 30-37°, essentially the same hue family as `accent`'s `#F5A623`
  (~hue 37°), just darkened and desaturated to ~29-30%. At that low a
  lightness, a 30% saturation matching the accent hue reads as literal
  brown, not "near-black with warmth." Desaturated all four to ~9-10%
  while keeping their relative lightness ordering (`subtle` < `DEFAULT` <
  `card` < `elevated`): `#120F0A`→`#121110`, `#1E1810`→`#1C1917`,
  `#2A2216`→`#262220`, `#110D08`→`#0F0E0D`. Re-synced the same three
  hardcoded-hex duplicates flagged last round: `globals.css` scrollbar-
  track, `InstagramEmbed.tsx` placeholder background, `ViewsChart.tsx`
  data-point hollow fill (all matched `bg.DEFAULT`/`bg.card`, not
  independent choices — see prior entry for why these three specifically
  need to move with the token). Verified via computed styles: body now
  `rgb(18,17,16)`, case-study/team/CTA cards now `rgb(28,25,23)` — R-G-B
  spread dropped from ~14-18 to 5, i.e. genuinely near-neutral rather
  than same-hue-as-accent-but-dark.
- **Audited `ResultCard.tsx` and the team section for leftover
  `text-accent`/`border-accent` instances the user flagged as "still
  orange."** Found none — the quote mark, mini-stat values, view count,
  and verified badge were already on `text-text`/`text-text-secondary`
  from an earlier sweep this session. Concluded the orange the user was
  seeing was the `bg.*` hue issue above (a same-hue-family dark brown
  reads as "orange" against the cream text), not leftover accent text.
  Left the two remaining accent uses in `ResultCard.tsx`
  (`hover:border-accent/25` on the card border, `bg-accent/[0.03]` quote-
  bar tint) as-is — both pre-approved in an earlier round as
  intentionally subtle, not part of this complaint.
- **Case-study card cleanup** (`components/ResultCard.tsx`), scoped to
  "cleaner," not a rebuild:
  - View-count block: added a "Total views" eyebrow label above the
    number and moved the inline "views" suffix out of the big number
    (it was crowding the `text-5xl` figure); `viewsSub` now sits below
    on its own line. Gives the stat a clear label → number → detail
    reading order instead of number-with-suffix + unlabeled detail.
  - Expandable Challenge/Approach/Result block: replaced inline
    `<strong>Challenge:</strong>` labels (competing for weight with the
    paragraph's own bold spans elsewhere on the card) with small
    uppercase eyebrow labels above each paragraph, `space-y-5` between
    blocks instead of `mt-3.5` per-paragraph, `leading-[1.7]` instead of
    `leading-relaxed`. Reads as three distinct labeled sections instead
    of a wall of bolded-inline text.
  - Minor spacing tightening for consistency: header block `pb-5`→`pb-6`,
    quote bar `py-5`→`py-6`, mini-stat tiles `p-3.5`→`p-4`/`gap-2.5`→
    `gap-3`, quote mark `text-4xl opacity-40`→`text-3xl text-text-dim`
    (was competing visually with the view-count number at the same
    opacity-driven weight).
- **Thienvu Vo's headshot swapped.** New file saved to
  `public/videos/team-thienvu-new.jpg` — arrived on disk as
  `team-thienvu-new.JPG` (uppercase extension); renamed to lowercase
  before referencing it, since macOS's case-insensitive-but-case-
  preserving filesystem would have hidden a mismatch that breaks on
  Vercel's case-sensitive Linux filesystem in prod. `team` array's
  `image` field in `app/page.tsx` now points at the new file; old
  `team-thienvu.jpg` left on disk unreferenced rather than deleted.
  Confirmed via Playwright (`naturalWidth`/`naturalHeight` + screenshot,
  not just a 200 on the file request) that it renders at full resolution
  and crops correctly under the card's `aspect-square object-cover` —
  first screenshot attempt caught it still lazy-loading (blank box) at
  300ms post-scroll, which was a verification-timing issue, not a code
  bug; a longer wait showed the photo rendering correctly.

## topic: trusted-by-logos — _2026-08-01 (four real clients added)_

Branch `redesign/agency-only` (still not merged).

- **Added four confirmed real clients** to the `trustedBrands` marquee in
  `app/page.tsx`: Hyperknow, Kortix, Tomo. Purely additive —
  all nine existing logos (Aonic, BlackBox AI, Causes, Codedex, Dubbing,
  Fable, Kicker, Liftoff, Makon AI) kept as-is.
- **Sourcing**: user could only make out a partial name ("...rtix") on a
  cropped screenshot of a competitor site (viewd.net)'s own trusted-by
  row. WebFetch got a flat 403 on viewd.net (bot-blocked); used the
  Playwright headless browser already set up in this session's scratch
  dir to load the live page directly and read the real DOM — image
  `src`/`alt` attributes for the SVG-based logos, and inline text content
  for the two clients rendered as plain styled wordmarks (`aonic`,
  Hyperknow — no logo asset, just styled text on viewd.net, confirmed by
  reading the surrounding HTML, not by inference). That resolved the
  full row: aonic, BlackBox AI, Hyperknow, Causes, Tomo,
  Fable, Kortix — the cut-off name was **Kortix** (`kortix.com`, the
  open-source "AI command center" behind the Suna agent; confirmed
  `kortix.ai` 301s to `kortix.com`, so `.com` is canonical). Four of
  those eight were already in our list (Aonic, BlackBox AI, Causes,
  Fable) — only Hyperknow, Kortix, and Tomo were new.
  "Tomo" had no logo asset on viewd.net to identify it by, and the name
  alone is ambiguous (surfboard shaper, mortgage lender, credit-card
  fintech all use it) — resolved to **TomoCredit** (`tomocredit.com`) on
  fit: a consumer fintech card app is the kind of DTC/app brand a
  creator-UGC marketplace like viewd would plausibly serve, versus a
  boutique surfboard maker or a mortgage lender.
- **Per the brief, none of the four logo assets were taken from viewd.net's
  rendering** — each was sourced from the client's own official site,
  fetched directly with the same Playwright browser (WebFetch 403'd on
  at least one target too, so this was the only working path all
  around):
  - **Kortix** — grabbed the exact inline SVG wordmark (icon + type,
    `fill="currentColor"`) straight from `kortix.com`'s nav, kept
    unmodified, recolored to white via CSS `color`, rendered to a
    transparent PNG.
  - **Tomo** — downloaded TomoCredit's own official asset directly
    (`tomocredit.com/images/tomoLogoWhiteGreen.svg`, `alt="TomoCredit
    Logo"`) — already white wordmark + teal accent dot, no background
    rect, so no recoloring or chip needed.
  - **Hyperknow** — no exposed SVG/asset URL (Framer site, icon is an
    inline data-URI background-image); took a real 3x-scale screenshot
    of their own nav lockup instead, then color-keyed white background
    out and remapped surviving ink to white via a luminance-alpha pass
    (Python/PIL) rather than a flat threshold, so the antialiasing
    survived and the edges stayed clean at marquee size.
  - All four cropped to their true content bbox and dropped into
    `public/logos/` following the existing naming convention (lowercase
    company key, `.png`), then wired into `trustedBrands` the same way
    every other entry is — no chip, `h-14 object-contain`, since none of
    the four has Liftoff's uncolor-keyable-gradient problem.
- Verified via Playwright against the running dev server: all 13 unique
  brands present in the marquee's DOM in the expected order, zero broken
  images (`naturalWidth`/`complete` checked, not just a 200), and
  individual element screenshots of all four new logos confirm they
  render at consistent `h-14` sizing alongside the existing set.

## topic: trusted-by-logos — _2026-08-01 (re-sourced all 9 originals, fixed Tomo, added 5 more)_

Branch `redesign/agency-only` (still not merged).

- **Re-sourced all nine original hand-saved logos** (Aonic, BlackBox AI,
  Causes, Codedex, Dubbing, Fable, Kicker, Liftoff, Makon AI) directly
  from each brand's live site rather than trusting the old files, which
  had baked-in backgrounds and inconsistent quality. Used the same
  Playwright scratch setup as before, scanning each site's header/nav
  for the actual logo asset (`<img src>` on real URLs, or an inline
  `<svg>`) instead of screenshotting rendered pixels, so every source is
  a real vector or an original transparent-background raster:
  - **Direct asset downloads** (already transparent, no recoloring
    needed beyond white-ifying monochrome ones): Aonic
    (`aoniclife.com/cdn/shop/files/AONIC_LOGO_BOLD.png`, a Shopify CDN
    file), Causes (`_next/static/media/Causes-logo.*.svg`, icon only),
    Codedex (`/images/coin-cropped.png`, icon only), Dubbing AI
    (`/assets/logo_header_icon-*.png`, icon+wordmark combined), Kicker
    (`/logo-icon.png` + `/logo-text.png`, served separately by their own
    Next app), Makon AI (`/_astro/logo-mark-onlight.svg` +
    `/_astro/logo-word-onlight.svg`, an Astro site).
  - **Inline SVGs pulled from live nav markup**: BlackBox AI
    (`fill="currentColor"`, recolored via CSS), Fable (multi-color badge
    icon + already-white "fable" text — used completely unmodified, no
    recoloring needed), Liftoff (icon only).
  - **Liftoff's `needsChip` requirement is gone.** The old hand-saved
    `liftoff.jpeg` had a baked-in diagonal blue gradient background that
    couldn't be color-keyed. The real vector, pulled straight from
    `liftoffrank.com`'s nav, turned out to use a `linearGradient` whose
    stops are both `white` (i.e. flat white dressed up as a gradient,
    presumably for a since-unused theming hook) — genuinely flat, no
    chip needed. Paired with typeset "Liftoff" text, same as the icon-
    only sources below. `needsChip` stays in the code as a dead but
    harmless escape hatch — flagged in a comment rather than deleted,
    since a future source could need it again.
  - **Icon-only sources paired with typeset wordmark text** (matching
    the existing Causes-style pattern from the prior Hyperknow
    round): Causes, Codedex ("Codédex"), Liftoff.
  - **Selective recolor, not full monochrome**: Softr's SVG has the
    3-color icon (blue/pink/yellow blocks) plus a near-black `#030712`
    wordmark fill — recolored only that one fill to white, left the
    icon colors untouched. Dubbing AI's PNG has a colorful mascot icon
    to the left and a dark navy-gray "Dubbing AI" wordmark to the
    right, baked into one raster with no way to select-by-fill — split
    the image at the icon/text pixel boundary (found by column-scanning
    for the icon's cyan/blue vs. the text's navy-gray) and recolored
    only the text half, keeping the icon's original alpha channel
    verbatim rather than re-deriving it from luminance (an earlier pass
    used a luminance-derived alpha for the recolored text and it came
    out visibly gray instead of crisp white — fixed by keeping the
    source pixel's own alpha and just overwriting RGB to pure white).
  - **Makon AI's icon needed a black/white swap**, not a flat recolor:
    the source is black ink (eyes, nose) on a near-white face fill,
    designed for a light background. Recoloring black→white directly
    would have produced a solid white blob (ink and fill both white,
    no contrast). Fixed by swapping instead: black ink → white,
    white/`#FFFEFE` face fill → transparent — result is a white linework
    panda-face silhouette against our dark background, which is the
    correct read for a dark-mode variant of a light-mode-only asset.
  - One extraction bug caught and fixed: Tomo's wordmark SVG (see
    below) was pulled via `element.outerHTML`, which does not include
    the `xmlns` namespace declaration present on the live DOM node —
    fine inline in a browser page (namespace is inherited from the
    parent HTML document) but invisible/unrenderable once saved as a
    standalone `.svg` file and loaded via `<img src>`. Fixed by adding
    `xmlns="http://www.w3.org/2000/svg"` back before rendering; the
    other extracted inline SVGs happened to already carry their own
    xmlns attribute in the source markup and didn't need the fix.
- **Tomo was mis-sourced last round.** The prior entry resolved "Tomo"
  to TomoCredit (`tomocredit.com`) by inference — a plausible fit for a
  DTC/app-brand creator marketplace's client roster, but not confirmed.
  This round the user confirmed the correct site is `tomo.ai` (a
  flower/sun-mark companion app, "500,000+ people ❤️ Tomo" on their own
  homepage) — different company entirely. Replaced `tomo.png` with
  `tomo.ai`'s actual icon + wordmark, both inline SVGs (`fill="currentColor"`)
  pulled from their nav and recolored to white.
- **Added five more real clients**: Cooksat (`cooksat.com`, `/assets/
  graphics/branding/CookSAT_vector_logo.svg` icon, paired with typeset
  "CookSAT"), Softr (`softr.io`, full combined SVG lockup from their
  Webflow CDN), Yorby (`yorby.ai`, `/yorby-logo-new.png` icon — a pale
  lavender abstract mark, left in its native soft tone rather than
  forced to pure white since that's the actual brand color and it reads
  fine against our dark background — paired with typeset "Yorby"),
  Dealism (`dealism.ai`, a Framer site — pulled the full lockup image
  straight from `framerusercontent.com`, recolored the dark wordmark to
  white), Notta (`notta.ai`, logo was embedded as a base64-encoded SVG
  data URI directly in the page's `<img src>` rather than a fetchable
  URL — decoded it, recolored `fill="black"` to white).
- **Full final roster, 18 clients**: Aonic, BlackBox AI, Causes,
  Codedex, Cooksat, Dealism, Dubbing AI, Fable, Hyperknow,
  Kicker, Kortix, Liftoff, Makon AI, Notta, Softr, Tomo, Yorby.
- Verified via Playwright against the running dev server. One real
  finding during verification, not a logo bug: the marquee's infinite-
  scroll track (`.animate-scroll`, a CSS `transform: translateX(...)`
  keyframe animation) freezes at an arbitrary mid-animation offset when
  paused via `animationPlayState`, which can leave a given logo's
  element sitting at a negative x position outside the viewport —
  `scrollIntoViewIfNeeded()` does nothing for a transform-positioned
  element (there's no scrollable overflow to scroll), so a screenshot
  taken right after landed blank for whichever logo the pause happened
  to catch off-screen, which briefly looked like a broken asset (it
  wasn't). Fixed the verification method by removing the animation
  class entirely instead of pausing it, so the track sits at its
  natural `translateX(0)` position and every element is reachable;
  re-ran the check and confirmed all 18 logos load with real
  `naturalWidth`/`naturalHeight` and paint correctly.

## topic: trusted-by-logos — _2026-08-01 (Makon/Tomo/Liftoff color restore)_

Branch `redesign/agency-only` (still not merged).

- **Makon, Tomo, and Liftoff were flat white/monochrome in the marquee
  while other logos showed real color** — not a shared filter bug (grepped
  the marquee JSX, confirmed no `grayscale`/`filter` class applied to any
  logo, `Image` elements are plain `object-contain`) and not corrupted
  files — each was a deliberate full recolor-to-white in the prior
  round's re-sourcing pass, made without checking whether the source
  actually had brand color to lose. Investigated each individually
  rather than assuming the same root cause for all three:
  - **Tomo**: the nav mark (`fill: rgb(44,37,17)`, a dark ink color) really
    is near-monochrome on their own site — but their `apple-icon.png`
    (`tomo.ai/apple-icon.png`) shows the same flower/face glyph rendered
    in real color (yellow petals, green face). Recolored the icon's
    petal path to `#FFE566` (sampled from the app icon) and the two eye
    paths to a dark ink `#2C2511`, kept the "Tomo" wordmark white.
  - **Makon**: the panda mark is genuinely black-and-white everywhere
    checked (nav, `favicon.svg`, `apple-touch-icon.png`) — no hidden
    color on the mark itself. But `makon.ai`'s primary CTA button uses a
    real brand purple, `rgb(139,44,251)` / `#8B2CFB` — recolored the
    "makon" wordmark to that purple, left the panda icon white
    (monochrome by design, not a bug).
  - **Liftoff**: the nav SVG's gradient stops are genuinely
    `white`→`white` (confirmed both from the static markup and
    `getComputedStyle(stop).stopColor` on the live page) — not a
    processing artifact, their nav mark really is flat white on their
    dark-navy site. The color lives in their app-icon/logo.png asset
    instead: a light-to-medium blue background chip
    (`rgb(43-71,171-183,255)`, roughly `#4FB2FF`) behind the same glyph
    rendered in dark navy. Recolored the icon itself to `#4FB2FF`
    (rather than reproducing the background-chip treatment, to stay
    consistent with how every other marquee logo is unboxed) and kept
    "Liftoff" white.
  - Verified against the live dev server, not just the static PNGs:
    screenshotted each logo's `<img>` element directly out of the
    running marquee and confirmed yellow/purple/blue render correctly
    in place.

## topic: hero-copy — _2026-08-01 (lowercase tagline, Let's Talk CTA)_

Branch `redesign/agency-only` (still not merged).

- **Headline lowercased**: "Make them remember." → "make them remember."
  per README's brand section (tagline is lowercase/small-caps with a
  trailing period; the hero headline hadn't been matched to it until now).
- **"Apply for a campaign slot →" replaced with "Let's Talk" sitewide**,
  plus a small Vo Creations mark icon inside the button next to the text.
  Grepped for the exact string first rather than guessing at call sites —
  three occurrences, not one: the hero CTA (`app/page.tsx`), `CTABlock`'s
  default `buttonText` prop (`components/CTABlock.tsx`, used once,
  unconfigured, so the default IS the live copy), and a separate,
  differently-styled button on the `campaigns/maxxd` dashboard page that
  a page-scoped grep for `app/page.tsx` alone would have missed.
  - The nav/footer logo (`/vocreations-logo.webp`) is a flat RGB webp
    with a near-black square baked into the background (no alpha
    channel) — unusable directly on a white button. Extracted just the
    white "V" glyph via the same luminance-alpha technique used
    throughout this session, recolored to black (the button is
    `bg-white text-black`), and saved as
    `public/vocreations-mark-black.png` for reuse in all three buttons.
- **"TRUSTED BY" label now gets the same ✦-flanked treatment as the
  hero's kicker badge** — same character, same `text-white text-[10px]
  leading-none` styling, just without the badge's pill border (the label
  wasn't pill-shaped to begin with and didn't need to become one).

## topic: showcase-marquee — _2026-08-01 (auto-scroll conversion, embeds)_

Branch `redesign/agency-only` (still not merged).

- **"Content that goes viral" converted from manual horizontal-scroll
  to an auto-scrolling marquee**, reusing the exact mechanism the
  Trusted By logo strip already uses: `overflow-hidden` wrapper, inner
  track duplicated (`[...items, ...items]`) and animated
  `translateX(0) → translateX(-50%)` for a seamless loop. Added a
  slower `animate-scroll-slow` (70s vs. the logo strip's 35s) in
  `tailwind.config.ts` — same `scroll` keyframe, just slower, since
  these cards are far bigger than a logo and 35s reads as frantic.
  - **Pauses on hover** (`hover:[animation-play-state:paused]`, a
    Tailwind arbitrary-property utility, no config change needed) —
    not explicitly requested, but without it the two self-hosted
    videos' existing hover-to-play/tap-to-unmute interaction would
    fight the card sliding out from under the cursor mid-hover.
    Platform embeds don't have an equivalent interaction to protect,
    but pausing is harmless for them too.
- **Removed post-1.mp4 and post-3.mp4** from `showcaseVideos`, kept
  post-2.mp4 and post-4.mp4. Added 10 new entries as platform embeds
  (8 Instagram, 2 TikTok, 1 Facebook reel — one Instagram link doubles
  the total to 10) rather than self-hosted files, per instruction not
  to download/rehost external posts. `showcaseVideos` is now a mixed
  union type (`type: "video"` for self-hosted, `type: "instagram" |
  "tiktok" | "facebook"` for embeds) rendered with a per-type branch in
  the marquee map.
- **Instagram**: reused the existing `components/InstagramEmbed.tsx`
  unmodified — its default (unloaded) state is already a simple
  `{url}/embed` iframe in an `aspect-[9/16]` box, which needs no click
  interaction to show real content and was already the right shape for
  a marquee card. Confirmed via Playwright against the actual embed URLs
  (not assumed): the bare iframe does render Instagram's full post
  chrome (header, media, like/comment icons) within the box, just takes
  a few seconds longer to paint than a local asset would.
- **TikTok**: new `components/TikTokEmbed.tsx`, using TikTok's official
  `tiktok-embed` blockquote + `embed.js` widget script — confirmed
  working end-to-end against both real URLs. TikTok's `embed.js`
  exposes no public re-scan/render API (`window.tiktokEmbed` only has
  `lib.receiveMessage`), so instead of a shared one-time script load
  (the `InstagramEmbed` pattern), each `TikTokEmbed` instance injects
  its own fresh `<script>` tag on mount — confirmed via an isolated
  test that appending the script *after* the blockquote already exists
  in the DOM (the React mount order) still gets it processed, since the
  script's `onload` does a full re-scan rather than a one-time init.
- **Facebook**: new `components/FacebookEmbed.tsx`, using the iframe
  Video Plugin (`facebook.com/plugins/video.php?href=...`), not the
  JS-SDK/`fb-root` approach — confirmed the plugin renders the specific
  public reel without an App ID and without the viewer needing to be
  logged in, even though navigating to the reel URL directly now hits a
  Facebook login wall (verified both paths independently: direct nav →
  login modal; plugin iframe → real video content, likes/comments count
  visible). This is the one embed most likely to have been "genuinely
  hard to extract cleanly" and it turned out fine.
- **All three new/reused embed components share the same shape**:
  `bg-bg-card rounded-2xl aspect-[9/16] border border-border overflow-hidden`,
  matching the self-hosted video cards' box so every card in the row is
  the same width and aspect ratio. Self-hosted cards are ~39px taller
  than embed cards (an extra footer row for likes/engagement/view-post
  link that the embeds don't have — their platform chrome already shows
  engagement inline) — acceptable per the brief ("official embeds...
  can't be hover-styled exactly... that's expected and fine"), and
  `items-center` on the track keeps the row visually aligned despite
  the height difference.
- **No embed needed a fallback** — Instagram, TikTok (both links), and
  the Facebook reel all render their real content cleanly via each
  platform's official embed method. Verified with real network requests
  against the live URLs during development, not just code review.

## topic: hero-stats-countup — _2026-08-01_

Branch `redesign/agency-only` (still not merged).

- **Hero stats (1B+ / 30+ / 500+ / 9) count up from 0 on scroll-into-view**,
  via a small local `useInView` (IntersectionObserver, `threshold: 0.3`,
  disconnects after first fire — fires immediately on mount if the row is
  already in the initial viewport, which it usually is on a `min-h-screen`
  hero) and `useCountUp` (`requestAnimationFrame`, easeOutCubic, 1400ms)
  defined inline in `app/page.tsx` — hero-only usage, didn't justify a
  `hooks/` directory for a first hook.
- **"1B+" has no honest literal count-up** (0→1 isn't a count; 0→1,000,000,000
  isn't readable at 60fps). Counts 0→1000 formatted as `${n}M+` while
  animating, and only on the final frame (`n >= 1000`) swaps to the fixed
  "1B+" label — reads as a satisfying climb through large numbers that
  lands on the real headline figure, not a literal frame-accurate count.
  "30+"/"500+" count straight to their value with a "+" suffix; "9" counts
  straight with no suffix.
- `StatCounter` is a separate child component (not a hook call inside
  `.map()`) — calling a hook conditionally-per-iteration inside a loop
  violates React's rules of hooks even when the array is a static
  constant; a child component per stat sidesteps that legitimately, each
  instance manages its own hook state independently.
- **Verified the count-up actually animates, not just jumps to the final
  value** — an early test polling every 250ms after `waitUntil: "load"`
  showed only the settled end state every time; the real cause was
  `"load"` plus the round-trip to read the DOM already eating most of the
  1400ms window before the first sample, not a broken animation. Re-ran
  polling every 100ms from `domcontentloaded` and captured the real climb
  (`0 → 166M+ → 370M+ → ... → 907M+ → 1B+`), confirmed easing and duration
  match spec before trusting it.

## topic: hero-floating-card — _2026-08-01_

Branch `redesign/agency-only` (still not merged).

- **Single floating showcase-post mockup added to the hero's right side**,
  `hidden xl:block` (1280px+) — explicitly not the two-column
  copy-left/cards-right layout from the `nav logo/border, two-column hero`
  entry above, which was reverted for unrelated reasons (a `mask-image`
  dimming bug, not the floating-card idea itself) but is the reason this
  round got tested carefully rather than assumed safe.
  - **Positioning**: `absolute right-6 2xl:right-16 top-1/2
    -translate-y-1/2`, sized `w-[220px]`, anchored to the `<section>`
    (not the `NAV_CONTAINER`-capped text column), so it sits in the
    empty right margin outside the text's line length rather than
    inside the same constrained container as the copy. Verified with
    real screenshots at 1280/1440/1600/1920px — the headline, subhead,
    buttons, and stats never come near the card's left edge at any of
    them — plus 1024px/390px to confirm the `xl:` breakpoint actually
    hides it below that width rather than leaving a half-collapsed state.
  - **z-index**: text column is `relative z-10`, card wrapper is `z-0`
    with `pointer-events-none` (the inner card itself is
    `pointer-events-auto`, so hover-to-play on the video still works) —
    belt-and-suspenders given the positioning alone should already
    prevent overlap; kept both rather than relying on position math
    alone a second time on this branch.
  - `aria-hidden="true"` on the wrapper — it's decorative, the same clip
    already exists non-decoratively in "Content that goes viral" below.
- **Content**: reuses `post-2.mp4` (3.7M views, 189K likes, 5.10% eng.),
  the better-performing of the two self-hosted clips still in
  `showcaseVideos` after the marquee round's trim — same
  `aspect-[9/16]` card shape, view-count badge, and hover-to-play/`#t=0.1`
  thumbnail handling as the showcase section's own cards, so it reads as
  the same design language rather than a one-off.
- **New `float` keyframe** in `tailwind.config.ts`
  (`translateY(0) ↔ translateY(-10px)`, `ease-in-out`, 5s, infinite) —
  verified via `getComputedStyle(...).transform` polling that it's
  actually oscillating (not frozen at one frame), not just visually
  eyeballed from a single screenshot.

## topic: hero-copy — _2026-08-01 (Let's Talk button restyled)_

Branch `redesign/agency-only` (still not merged, supersedes the CTA-copy
part of the same-named entry above — that entry is still current for the
"Let's Talk" text/icon-inclusion decision, this one only changes the
button's visual treatment).

- **"Let's Talk" restyled from a solid white pill to an outlined pill**
  (`border border-white`, `bg-transparent`/`hover:bg-white/10`, closer to
  good-marketing.co's button treatment) at all three call sites (hero,
  `CTABlock` default, `campaigns/maxxd`) — explicitly kept monochrome
  white/cream, not good-marketing's amber/gold, per the standing
  no-orange-on-buttons decision.
- **New `public/vocreations-mark-white.png`** — the outline button needs
  white text/icon on a transparent background, and the icon file that
  existed (`vocreations-mark-black.png`, made for the old *solid white*
  button) is black ink, invisible against the dark page background an
  outline button now shows through. Extracted the same way as the black
  version — luminance-alpha off `vocreations-logo.webp`, just filled
  white instead of black — rather than trying to reuse or recolor the
  black one at render time.
  - No separate "boxed icon" bug existed to fix — the icon was already a
    plain inline `<Image>` with no background wrapper in the JSX; the
    solid-white-pill treatment just made a black glyph against a bright
    white pill look more visually separated/boxed than it does now
    against a transparent/outlined button. Addressed by matching the
    requested end state (icon plain and inline, no visual box) rather
    than hunting for a "background box" that turned out not to be there
    in the markup.

## topic: hero-story-card — _2026-08-01_

Branch `redesign/agency-only` (still not merged). Supersedes the
`hero-floating-card` entry above's *content* (still a single floating
card, still `hidden xl:block`, still `animate-float` — only what's inside
the card changed, from a static video to a 4-stage loop).

- **Confirmed the 4-stage animation had never actually been built** before
  starting — the previous turn's summary described it, but `app/page.tsx`
  still had the single static `post-2.mp4` card verbatim. Checked via
  `grep` before writing any code rather than trusting the prior summary,
  per the user's explicit framing of this turn ("if it did get built...
  skip to the fixes"). It hadn't.
- **New `components/HeroStoryCard.tsx`**: a self-contained looping
  mockup — account created → posting content → views climbing → revenue
  growing, ~2.8s per stage, crossfades via opacity on absolutely-stacked
  `StageWrap`s inside one fixed `aspect-[9/16]` card. Each stage's own
  counters (`useCountUp`) reset and replay from 0 every time that stage
  becomes active again, not just on first mount, so the loop feels alive
  on every pass, not just the first. A thin 4-segment progress bar at
  the top (Instagram-story-style) fills over each stage's dwell time —
  not explicitly requested, but a natural, cheap companion to a staged
  loop that makes the cycling legible at a glance.
  - Only advances while the card itself is on-screen
    (`IntersectionObserver`, kept alive rather than disconnected after
    first match — the hero-stats `useInView` disconnects after one fire
    since it only needs to trigger once, this one needs to keep tracking
    to pause/resume as the user scrolls).
  - **Real bug caught before shipping**: stage 2's 3×3 video-thumbnail
    grid used `aspect-[9/16]` per cell (a full vertical-video ratio) —
    at the card's actual 240px width that grid alone was taller than
    the whole card, and the "Posting content" label silently clipped
    off the bottom edge (the card's `overflow-hidden` hides overflow
    rather than growing the box). Caught by screenshotting each stage
    individually rather than only checking stage 1, fixed by making the
    thumbnails `aspect-square` (how a real profile grid actually looks),
    reverified via `scrollHeight === clientHeight` on the card plus
    fresh screenshots of all four stages showing no clipping.
- **Extracted `useCountUp` into `components/useCountUp.ts`**, shared
  between the hero stats and the new story card rather than duplicated —
  it's now used in two genuinely different places with different
  trigger semantics (fire-once vs. replay-on-reactivate), which the
  hook already handled correctly (resets to 0 whenever `trigger` goes
  false), so no behavior needed to change to make it shared.

## topic: hero-layout-proportions — _2026-08-01_

Branch `redesign/agency-only` (still not merged).

- **The floating card was crowding/nearly touching the right edge of the
  viewport at common laptop widths** (1280-1440px) — margin to the
  viewport edge measured -24px to -64px relative to where I'd checked
  before (i.e., inside the section's `overflow-hidden`, not actually
  clipped, but close enough to read as cut off with zero breathing
  room). Root cause: the card was `absolute`-positioned in the margin
  *outside* the `NAV_CONTAINER`-capped text column (max 1100px,
  centered), not inside it — so its available space was whatever the
  browser happened to leave outside a container sized independently of
  it, not a real proportional share. At 1280px that outside margin is
  only ~90px, thinner than the card itself.
  - **Fixed by making it a real two-column layout inside the same
    container** instead: `NAV_CONTAINER` wraps a `flex xl:flex-row
    xl:justify-between` row, left column capped `xl:max-w-[620px]`
    (down from the effectively-unbounded width it had before), right
    column a fixed `w-[240px]`. Both now draw from the same 1100px
    budget, so the split is proportional at every width rather than
    dependent on leftover space. Re-measured: margin to viewport edge
    is now 114px (1280px) up to 434px (1920px), gap between text and
    card is a constant 192px at every width checked.
  - Headline now wraps to two lines ("make them" / "remember.") at the
    narrower column width instead of one — a clean word-boundary break,
    not a mid-word hyphenation, and a very common hero pattern; not
    treated as a regression. Subheading's own `max-w` tightened from
    760px to 560px since the parent column is now the binding constraint
    at `xl`+ anyway.
- **Hero stats count-up slowed from 1.4s to 2.2s** (`STATS_COUNT_DURATION`
  in `app/page.tsx`) — the first cut was too fast to actually read the
  numbers climbing, confirmed by polling the DOM every 200ms and finding
  it settled well under a second in practice. Re-verified after the
  change: samples now show a visible climb out to ~2.4s before landing
  on the final value. The story card's own internal counters stayed at
  their original ~1.8s (tuned to fit inside a single ~2.8s stage
  window, a different constraint than the hero stats').

## topic: hero-story-card — _2026-08-01 (4 stages → 6, real process)_

Branch `redesign/agency-only` (still not merged). Extends, doesn't
supersede, the entry above of the same topic name.

- **Expanded from 4 stages to 6** to cover the actual process end to
  end: sourcing creators → building strategy → accounts warming up
  (was "account created") → posting content (unchanged) → views &
  engagement (was "views climbing," added a secondary engagement-%
  stat) → revenue & growth (was "revenue growing," added a 3-chip row
  for revenue/users/awareness instead of one number). Same loop
  mechanic, same ~2.8s/stage, same card size — only the stage content
  changed. `StagePostingContent` left byte-for-byte unchanged per the
  brief ("already built, already reads well, don't change it").
- **Stage 3 (accounts warming up) and its stat row now take real
  styling cues from Vo Creations' actual Instagram**, not a generic
  mockup — checked `instagram.com/vocreations` directly (its `og:
  description` confirms the real stat-line convention: "9 Followers, 7
  Following, 0 Posts") and matched the layout it actually renders:
  circular avatar with the username beside it (not stacked above/
  below), and stat pairs as a bold number over a small label, side by
  side — replaced the old single inline sentence
  ("0 posts · 0 followers") with that two-stat-pair layout.
- **New stages (sourcing, strategy)**: sourcing shows 4 avatar circles
  with a checkmark badge landing on each in a staggered sequence;
  strategy shows a small checklist card (4 items) fading/sliding in
  top to bottom. Both follow the same "real content, simple execution"
  bar as the existing stages — no new visual language introduced.
- **Reverified no overflow on any of the 6 stages** the same way the
  4-stage version's bug was caught last time: `scrollHeight ===
  clientHeight` on the card plus a screenshot of every stage
  individually (not just spot-checking one or two) — all six fit
  cleanly inside the same fixed `aspect-[9/16]` card with room to
  spare, no repeat of the aspect-ratio mistake from last round.

## topic: marquee-polish — _2026-08-01_

Branch `redesign/agency-only` (still not merged).

- **Both marquees (Trusted By, Content that goes viral) now fade to
  the background color at their left/right edges** instead of hard-
  cutting — a `mask-image` linear-gradient (transparent → opaque over
  the first/last ~12% of the container width) on the `overflow-hidden`
  wrapper, not the scrolling track (masking the track would have moved
  the fade with the animation instead of anchoring it to the
  container). Needs both `maskImage` and `WebkitMaskImage` — Safari
  doesn't support the unprefixed property. Shared as one
  `edgeFadeStyle` object in `app/page.tsx` rather than duplicated
  inline on both wrappers, since it's the same mask for both.
- **Both marquees slowed ~1.7x** (`scroll`: 35s→60s, `scroll-slow`:
  70s→120s, in `tailwind.config.ts`) — both read as too fast to
  actually track a given logo or card as it passed. Verified the
  computed `animationDuration` on the live page (60s/120s) rather than
  just trusting the config value made it through the build unchanged.

## topic: homepage-section-order — _2026-08-01_

Branch `redesign/agency-only` (still not merged).

- **Reordered homepage sections in `app/page.tsx`**: Case Studies
  (`id="results"`) now sits directly after "Our Work" (Content that
  goes viral), and How It Works now sits directly after Team, right
  before FAQ. New order: Hero → Trusted By → Our Work → Case Studies →
  Team → How It Works → FAQ → Final CTA. Pure relocation — moved the
  How It Works block (comment + `<section>`) as one unit and removed
  the now-doubled-up divider next to it; no content inside any section
  changed.

## topic: lets-talk-button-polish — _2026-08-01_

Branch `redesign/agency-only` (still not merged).

- **Icon moved from the left of "Let's Talk" to the right**, at all
  three call sites (hero, `CTABlock` default, `campaigns/maxxd`) — now
  reads "Let's Talk [mark]" instead of "[mark] Let's Talk".
- **Real bug found and fixed**: the "visible box around the icon" the
  user reported wasn't a wrapper `<div>` (there wasn't one) — it was
  `public/vocreations-mark-white.png` (and `-black.png`) carrying a
  faint non-zero alpha across almost the *entire* canvas, not just the
  glyph. Root cause: the luminance-alpha extraction script mapped
  alpha directly from luminance with no cutoff, and the source
  `vocreations-logo.webp`'s "black" background is actually
  `rgb(~10,11,15)`, not pure black — that small non-zero luminance
  became a small non-zero alpha (~12/255) *everywhere*, reading as a
  faint light haze/box behind the glyph once composited onto the
  button. Fixed by adding a luminance threshold (0.10) below which
  alpha is forced to exactly 0, then rescaling the remaining range so
  the glyph's own antialiased edges stay smooth — re-verified corner
  alpha is exactly 0 post-fix (was 12) and the bbox crop shrank to the
  glyph's real bounds (was inflated by the haze). Regenerated both
  `vocreations-mark-white.png` and `-black.png` with the same fixed
  script since both shared the same root cause.

## topic: showcase-marquee — _2026-08-01 (self-hosted cards unified with embeds)_

Branch `redesign/agency-only` (still not merged). Extends the entry of
the same topic name above.

- **Self-hosted video cards restyled to match the embed cards'
  structure** — they were the odd one out: `aspect-[9/16]` video
  *plus* a separate `p-3` footer row below it (likes/engagement/view-
  post link), making them taller overall than the Instagram/TikTok/
  Facebook cards, which are a single `aspect-[9/16]` box with the
  label/link overlaid via an absolute-positioned bottom gradient bar.
  Moved the self-hosted cards to the same pattern: outer wrapper is
  now `bg-bg-card rounded-2xl aspect-[9/16] relative overflow-hidden
  border border-border` (identical classes to the embed components),
  video fills it via `absolute inset-0`, and the likes/engagement/
  view-post row is now an absolute bottom gradient overlay instead of
  a separate box below. Moved "Tap to unmute" from bottom-left to
  top-right to free up the bottom edge for the new overlay. Net
  result: every card in the row — self-hosted or embedded — is now
  the same aspect ratio, corner radius, and border treatment, matching
  as closely as each platform's embed constraints allow (per the
  brief; embeds still can't be hover-styled identically, that's
  expected).

## topic: team-section-polish — _2026-08-01_

Branch `redesign/agency-only` (still not merged).

- **Heading**: "Proven Viral Creators" → "Proven Viral Creators,
  Turned Agency Operators."
- **Bios rewritten**: Thienvu's title "Founder of Vo Creations
  Mentorship" → "CEO of VoC Mentorship" (second line unchanged).
  Daniel's title "150M+ views as a creator" → "COO of VoC Mentorship";
  his second line expanded from "$200K+ in earnings" to a full
  creator-economy-operator bio that folds the old figure back in
  ("...Also generated 150M+ views as a creator and $200K+ in
  earnings").
- **Thienvu's photo crop**: default `object-position: center` left
  too much empty grass/pillar above him. Added a per-team-member
  `imagePosition` field to the `team` array (`"center 75%"` for
  Thienvu, plain `"center"` for Daniel, who didn't need a change),
  applied via inline `style={{ objectPosition: t.imagePosition }}`
  rather than a Tailwind utility class — the value needs to vary per
  team member at runtime, which Tailwind's JIT can't do from a
  dynamic string. Chose an inline style over a second hardcoded
  Tailwind class conditional since a plain CSS value here is simpler
  and just as explicit.

## topic: footer-polish — _2026-08-01_

Branch `redesign/agency-only` (still not merged).

- **Footer's bottom bar had a brown tint** — not a bad token choice
  like the CTA-block fix earlier in this branch, but the `<footer>`
  itself has no background color at all, so it's transparent to
  `body`'s `background-image` in `globals.css`: two maroon radial
  gradients (`rgba(120,24,24,...)`) anchored to the *viewport's*
  top-left and bottom-right corners via `background-attachment:
  fixed`. Since the footer is the last thing on the page, it's
  usually sitting right where the bottom-right corner gradient is
  strongest when scrolled into view — the bottom bar specifically,
  being the lowest content, catches the most concentrated dose. Fixed
  by giving the whole `<footer>` an explicit `bg-bg` (not just the
  bottom-bar div) so nothing in it is transparent to that fixed
  gradient, rather than patching only the specific div the user
  flagged — the same root cause could just as easily show up higher
  in the footer on a short viewport.
- **Tagline**: "Your in-house UGC program, without the overhead." →
  "Your world-class in-house UGC program, without the overhead."

## topic: hero-story-card — _2026-08-01 (real iPhone shell, not a generic card)_

Branch `redesign/agency-only` (still not merged). Extends the entries of
the same topic name above — only the outer shell changed, stage content
is untouched except where noted.

- **Outer container rebuilt as a real iPhone mockup**, not a plain
  rounded card: an outer "bezel" div (`rounded-[42px]`, a subtle metal-
  toned gradient, thin light border) wraps an inner "screen" div at a
  smaller radius (`rounded-[34px]`) with visible bezel band between
  them — the two-radius structure is what actually reads as a phone
  rather than a big rounded rectangle. A dynamic-island cutout (solid
  black pill, top-center) replaced the old bare progress-bar strip as
  the top-most element; the strip didn't disappear, it moved to sit
  just below the island (matching how real iOS apps like Instagram
  Stories lay out their own progress segments in the safe area under
  the island, not overlapping it).
- **Vo Creations mark now lives inside the island itself** — a tiny
  white V-mark (`vocreations-mark-white.png`) centered in the pill, as
  if the phone were mid-way through a branded Live Activity — rather
  than a separate watermark badge bolted onto a corner. Directly
  addresses "reads as distinctly Vo Creations branded, not a generic
  phone screen."
- **Card widened** from `w-[240px]` to `w-[264px]` ("slightly bigger").
  Re-verified no hero overlap at 1280/1440/1920px afterward — margin
  to the viewport edge is unchanged (114-434px, same as before the
  resize, since the card grew into its own already-generous gap rather
  than encroaching on the text column), gap between text and card
  dropped from 192px to 168px, still comfortable.
- Every `StageWrap` needed more top clearance for the taller new chrome
  (island + repositioned progress bar takes real vertical space the
  old bare strip didn't) — changed from uniform `p-5` to `px-5 pb-5
  pt-16`. Reverified all six stages individually for overflow the same
  way as every prior round on this card: `scrollHeight === clientHeight`
  plus a screenshot of each stage, not just the first one.

## topic: showcase-marquee — _2026-08-01 (zero self-hosted videos left, YouTube added, interleaved)_

Branch `redesign/agency-only` (still not merged). Extends the entries of
the same topic name above.

- **The 2 remaining self-hosted mp4 cards are gone.** Both were the
  *same underlying posts* as two existing Instagram links already in
  the array's source data (`postUrl` on the old video entries pointed
  at `DTRCvh2E1Lu`/`DUMI_NwD0Xa`) — replaced with the real Instagram
  embed of each post instead of re-hosting or re-deriving anything.
  `showcaseVideos`' type union dropped `"video"` entirely; the carousel
  JSX lost its whole self-hosted-video branch (video element, hover-
  play handlers, `#t=0.1` thumbnail trick) — now a single 4-branch
  embed-only render (Instagram/TikTok/Facebook/YouTube). Confirmed via
  `document.querySelectorAll("video").length === 0` on the live page,
  not just by reading the code.
- **Added 2 YouTube Shorts** via a rebuilt `components/YouTubeEmbed.tsx`
  — it existed already but was unused anywhere on the site and shaped
  for a different context (`{videoId, title, watchUrl}` props,
  `aspect-video` landscape box, from what looks like leftover
  scaffolding). Realigned it to the same `{url, label}` prop shape and
  `aspect-[9/16]` card treatment as TikTok/Facebook/Instagram, since
  it's unused elsewhere so realigning it carried zero regression risk.
  Extracts the video ID from a `/shorts/{id}` URL (also handles
  `?v=`/`youtu.be/` in case a non-Shorts link is ever added) and shows
  a click-to-load thumbnail (`img.youtube.com/vi/{id}/hqdefault.jpg`)
  with a YouTube-red play button, matching the other embeds' lazy-load
  pattern.
- **Interleaved by platform** — 14 items total (2 TikTok, 9 Instagram,
  1 Facebook, 2 YouTube), reordered so consecutive cards are usually a
  different platform. Instagram is the clear majority (9 of 14), so by
  the pigeonhole principle a handful of adjacent Instagram-Instagram
  pairs are mathematically unavoidable in any arrangement — targeted
  "never more than 2 in a row, no platform blocked together" rather
  than zero adjacent repeats, which isn't achievable with this mix.
- **Subheading**: "Real UGC from our trained creator network." → "Real
  UGC from our trained creator network across TT, IG, FB & YT."

## topic: trusted-by-logos — _2026-08-01 (uniform visual footprint)_

Branch `redesign/agency-only` (still not merged). Extends the entry of
the same topic name above.

- **Every logo now renders inside the same fixed `w-[130px] h-14` box**
  (both the normal branch and the unused-but-kept `needsChip` branch),
  with the `<Image>` itself set to `max-w-full max-h-full w-auto h-auto
  object-contain` so it scales to fit the box on whichever axis is
  tighter for that logo's aspect ratio, instead of the old fixed-height-
  only (`h-14 w-auto`) rule that let wide wordmarks render much wider
  than compact icon+text logos. Verified via `getBoundingClientRect()`
  on six consecutive logos in the live marquee — all exactly 130×56,
  not just eyeballed from a screenshot. Track gap tightened from
  `gap-x-12` to `gap-x-10` since the now-uniform boxes read a little
  emptier at the old spacing.

## topic: result-card-orange-audit — _2026-08-01_

Branch `redesign/agency-only` (still not merged). Orange kept resurfacing
in this section across earlier rounds, so this pass was a full grep, not
a spot check — every instance found is listed here, not just the ones
fixed.

- **Full search performed**: `text-accent`, `border-accent`, `bg-accent`,
  `fill-accent`, `stroke-accent` (case-insensitive), plus the three known
  amber hex literals (`#F5A623`, `#E08A1E`, `#f7c157`), across
  `components/ResultCard.tsx` and the Case Studies section wrapper in
  `app/page.tsx` (including `Label.tsx`, its section kicker). Exactly
  two hits, both in `ResultCard.tsx`, both already covered above — no
  hardcoded hex, nothing in the Case Studies wrapper itself, nothing in
  hover/focus states beyond the two found:
  1. `hover:border-accent/25` on the card's outer border (line 42) —
     the card's border brightened to amber on hover.
  2. `bg-accent/[0.03]` on the quote bar (line 90) — a near-invisible
     but real amber tint behind every quote.
  Fixed both to the neutral equivalent at the same opacity:
  `hover:border-white/20` and `bg-white/[0.03]`.
- **Real, separate bug found while adding logos to the 3 new cards**:
  the logo chip (`bg-white`) was making most logos *invisible*, not
  orange — checked actual pixel data on all 7 case-study logo files and
  found `blackbox.png` and `aonic.png` are 100% white
  ink (monochrome, sourced for the dark Trusted By marquee), so on a
  white chip they rendered as blank space; `fable.png`/`codedex.png`/
  `liftoff.png` are partially white and only their colored portions
  survived. Not what was asked for this round, but directly blocks "add
  logos to all case study cards" from actually being visible, so fixed
  it: chip background `bg-white` → `bg-bg-elevated` (the same token
  every other elevated surface in the card already uses — tag pills,
  mini-stat tiles), padding `p-1` → `p-1.5` for a touch more breathing
  room against the darker background. All 7 logos (4 existing + 3 new)
  now genuinely visible, confirmed by screenshot, not just present in
  the DOM.
- **3 new case-study cards** (Liftoff, Aonic) use
  `ResultCard`'s existing lighter path — no `quote`/`challenge`/
  `approach`/`result` passed (made `quote`/`quoteSource` optional on the
  interface rather than passing empty-string workarounds), so
  `expandable` is `false` and no "Click for full case study" / expand
  affordance appears, matching the brief's "non-expandable pattern"
  with zero changes to the component's rendering logic. Creator counts
  ride in `viewsSub` ("3 months / 50 creators" etc.) — the same compact
  format the four existing cards already use, not a new field. Tags are
  a single verified-not-guessed category each: Liftoff "Fitness app"
  and Aonic "Health & wellness" both confirmed by fetching their own
  sites' meta description just now (`aoniclife.com`: "Make healthy
  living enjoyable."). No funding/
  location/specific claims invented for any of the three.

## topic: showcase-marquee — _2026-08-01 (3 more videos folded in)_

Branch `redesign/agency-only` (still not merged). Extends the entries of
the same topic name above.

- **Added 2 Instagram + 1 TikTok**, bringing the carousel to 17 items
  (11 Instagram, 3 TikTok, 1 Facebook, 2 YouTube). Folded into the
  existing interleaved order rather than appended after the last item —
  inserted where they best broke up existing same-platform runs, same
  approach as the original interleave.
- **Subheading platform order**: "...across TT, IG, FB & YT." → "...across
  IG, TT, FB & YT."

## topic: result-card-simplify — _2026-08-01_

Branch `redesign/agency-only` (still not merged). Supersedes the card
structure from the `result-card-orange-audit` entry above (that entry's
orange fixes and the `bg-white` → `bg-bg-elevated` logo-visibility fix
are both still current, just the chip itself is gone now).

- **Removed three things from every card**: the logo's boxed chip
  background (logo is now a plain `<Image>` in a fixed `h-9 w-[100px]`
  box, `object-contain`, no background — same fixed-box-plus-
  object-contain principle as the Trusted By marquee logos, scaled down
  for sitting inline next to a company name instead of alone in a
  row), the tag-pills row entirely (`tags` prop removed from the
  component and every call site, not just hidden), and the quote bar
  entirely (`quote`/`quoteSource` removed from the component and every
  call site — the four cards that had real quotes lost them too, per
  the brief).
- **Every card is expandable now** — `expandable` used to be computed
  from `!!(challenge || approach || result)`, so the three factless
  cards (Liftoff/Aonic) rendered with no click affordance at
  all. Removed that gate; every card always shows "Click for full case
  study" and toggles open. The three factless cards' expanded state is
  the `miniStats` grid only (views/creators/timeframe, all real
  numbers already used elsewhere on each card) — no challenge/approach/
  result invented for them, matching the brief exactly. Also removed
  the unused `note` prop (`"non-expandable cards like Lore"` — that
  pattern is obsolete now that nothing is non-expandable).
  - `miniStats` grid now goes 3-wide instead of 4-wide when there are
    exactly 3 stats (`miniStats.length === 3 ? "md:grid-cols-3" :
    "md:grid-cols-4"`) — the three new cards only have 3 real numbers
    (views/creators/timeframe), and a 4-column grid with one empty slot
    read visibly lopsided.
- **Reordered cards by view count**: Liftoff (151M+) → Aonic (31M+) → Fable (25.4M) → BlackBox AI (11.5M) → Makon AI
  (10.2M) → Codedex (10M+).

## topic: logo-sizing-fix — _2026-08-01_

Branch `redesign/agency-only` (still not merged). Fixes the actual root
cause behind a complaint that had already come up once before ("Aonic
too big, BlackBox too small") and been half-addressed with per-file
sizing tweaks rather than the systemic fix below.

- **The Aonic logo was not missing, broken, or falling back to text** —
  `public/logos/aonic.png` is a real, valid 720×213 PNG (verified:
  opened it, confirmed a genuine "Aonic" wordmark when composited onto
  a dark background — the file just reads as blank white when previewed
  on a white background, the same white-ink-on-transparent situation
  that's come up repeatedly this branch). The actual bug: its content
  filled 100% of the canvas, zero transparent padding on any edge.
- **Real root cause, checked across all 18 files in `public/logos/`
  via bbox-vs-canvas measurement**: every logo was sized with
  `object-contain` inside a fixed box, which fits the image's full
  *canvas* dimensions into the box — not its visible content. Files
  varied from 0% baked-in padding (`aonic.png`, `dealism.png`,
  `dubbing.png`, `hyperknow.png`, `kortix.png`) up to
  62% vertical padding (`causes.png`, `cooksat.png`, `makon1.png`).
  A zero-padding file's real content fills its fitted box entirely; a
  62%-padding file's real content only fills a fraction of the same
  box — same CSS treatment, wildly different visual weight, entirely
  explained by how each file happened to be cropped when it was
  originally sourced/processed, not a rendering bug.
  - Fixed at the source: cropped all 18 files in `public/logos/` to
    their tight content bbox in place (`Image.getbbox()` +
    `.crop(bbox)`), removing 100% of the baked-in padding from every
    file. Now the canvas *is* the content for every logo, so
    `object-contain` in a fixed box produces consistent visual weight
    everywhere, by construction, not by chance.
- **New `components/LogoImage.tsx`** — the one place the fixed-box +
  `object-contain` technique is implemented, used by both the Trusted
  By marquee and `ResultCard.tsx` (the caller supplies the box size via
  `boxClassName`; the sizing *mechanism* is identical everywhere). This
  is the "systemic fix, not a one-off tweak" the brief asked for — any
  third place logos get added later inherits the same correct behavior
  automatically instead of needing its own bespoke sizing rule.
- Verified via `getBoundingClientRect()` on all 7 case-study logos live
  on the page: every box is exactly 130×36, not just eyeballed from a
  screenshot.

## topic: result-card-simplify — _2026-08-01 (redundant name text removed)_

Branch `redesign/agency-only` (still not merged). Extends the entry of
the same topic name above.

- **Removed the company-name text sitting next to the logo** — the
  header row is now just the logo (via `LogoImage`) and the big view
  stat; `company` stays in the props (used for the image's `alt` text
  and a text fallback if a card is ever added without a `logo`), it
  just no longer renders as a second, redundant visible label.

## topic: ambient-glow — _2026-08-01_

Branch `redesign/agency-only` (still not merged).

- **New `components/AmbientGlow.tsx`**, rendered once in `app/layout.tsx`
  (`position: fixed`, `-z-10`, `pointer-events-none`) so it's present
  site-wide rather than restarting per-section — two soft radial-
  gradient ellipses (cream/white, not the reference image's gold, per
  the brief — this site is monochrome) on independent transform-only
  keyframe animations (`translate` + `rotate`, 18s/22s, ease-in-out,
  infinite, offset by a 1.5s delay so they don't move in lockstep).
  Softness comes from the gradient's own falloff, not a `blur()`
  filter — blurring an element this large every frame is real paint
  cost, a gradient that's already soft at the DOM level animates for
  free since only `transform` changes.
- **Real blocker found and fixed**: the glow initially rendered
  correctly in the DOM (`-z-10`, confirmed via computed style) but was
  completely invisible in the hero — the hero `<section>` had its own
  explicit `bg-bg`, an opaque box that paints over anything behind it
  regardless of z-index or color similarity to what's underneath.
  `z-index: -1` only protects a fixed element from being covered by
  *content*, not from being painted under an opaque sibling's own box
  background. Fixed by removing the hero's `bg-bg` — it was redundant
  with `body`'s own `bg-bg` (same token, painted as the canvas
  background either way), so the fix has zero visual effect with the
  glow off and unblocks it in the hero specifically. Left `CTABlock`'s
  and the footer's own explicit backgrounds alone — those were added
  earlier this branch to fix a real bug (the body's separate maroon
  corner-glow gradient bleeding through into the footer's bottom bar),
  and undoing them risks reintroducing that, for a section where the
  ambient glow already isn't the point.
- Verified glow presence + text legibility by screenshotting every
  section (hero, Trusted By, Our Work, Case Studies, Team, How It
  Works, FAQ, CTA/footer) — visible and non-distracting everywhere it
  has an unobstructed opaque-free background, fully absent only where
  a section/card has its own solid `bg-bg-card`/`bg-bg-elevated` (by
  design, not a bug — those cards are opaque for unrelated reasons).
  Confirmed the animation is actually running (not a single static
  frame) by polling `getComputedStyle(...).transform` on both blobs 3s
  apart and seeing both matrices change independently. Confirmed no
  interactive element is blocked: FAQ accordion still expands on
  click, nav links still navigate, and `document.elementFromPoint()`
  at the "Let's Talk" button's exact center returns the button itself,
  not the glow div, proving `pointer-events: none` holds even directly
  over the glow's brightest point.

## topic: ambient-glow-v2 — _2026-08-01 (rebuilt as a swirling beam, was too subtle)_

Branch `redesign/agency-only` (still not merged). Supersedes the shape/
opacity/motion details of the entry above; the fixed-position/z-index/
transform-only architecture is unchanged.

- **Two roughly-square, low-opacity blobs → three elongated "ribbon"
  shapes.** Each ribbon is a wide/short box (`w-[120-150vw] h-[18-24vw]`)
  with an ordinary centered `radial-gradient` inside it — the box's own
  aspect ratio does the elongation, not an eccentric gradient shape. A
  static rotation (`-8deg` to `-34deg`) plus three different positions
  gives each ribbon a distinct diagonal. Three ribbons at three angles,
  each independently animated, is what reads as a curving/swirling beam
  — a single ribbon would just look like a bar sliding back and forth.
- **Opacity roughly tripled** (peak core up to 55% white, was 16%) —
  the first version read as a faint darkening, not a visible glow.
  Re-verified text contrast across every section afterward (see below);
  raising visibility meaningfully doesn't cost legibility because the
  gradient still falls off to fully transparent by ~78% of the shape.
- **Motion redone**: two keyframes with 0/50/100% stops → three
  keyframes (`glowDriftA/B/C` in `tailwind.config.ts`) with 4 stops each
  (0/33/66/100%) and larger translate/rotate magnitude, so each ribbon's
  path is a loose organic loop instead of a simple back-and-forth.
  Durations kept in the requested 15-20s band (17s/20s/15s) with
  staggered delays so the three never move in lockstep. Still
  transform-only (translate + rotate) — no `blur()`, no layout
  properties — so this stays GPU-composited with zero extra paint cost
  per frame versus the v1 version.
- Reverified everything the v1 entry verified, at the new higher
  opacity: screenshotted every section for legibility, polled
  `getComputedStyle(...).transform` on all three ribbons 3s apart and
  confirmed all three matrices changed (animation genuinely live, not a
  static frame), and confirmed `document.elementFromPoint()` at the
  "Let's Talk" button's center still returns the button, not a ribbon
  div, even at the glow's brightest point.

## topic: hero-story-card-v2 — _2026-08-01 (real iPhone 17 Pro Max shell + real photos/color)_

Branch `redesign/agency-only` (still not merged). Extends the
`hero-story-card` entries above — stage *logic* (crossfade, counters,
stage order) is unchanged; this is the outer shell plus what fills each
stage.

- **Bezel thinned and re-proportioned for current iPhone design
  language**: outer radius `42px → 46px`, bezel band `p-2 (8px) →
  p-[3px]`, inner screen radius `34px → 43px` (kept concentric with the
  thinner band). A flat two-stop gradient border (`from-[#3a352e]
  to-[#141210]`) was replaced with a 7-stop diagonal gradient
  (`linear-gradient(135deg, ...)`) alternating lighter/darker tones to
  read as a brushed titanium edge rather than one flat metal color.
- **Side buttons added**: four small divs on the outer `relative`
  wrapper (not the `overflow-hidden` screen div, which would clip
  anything positioned outside its own bounds) — action button + volume
  up/down as three separate protrusions on the left edge, power button
  as one longer protrusion on the right edge, matching real button
  placement and relative lengths.
- **Dynamic Island resized** `76×24px → 72×22px` to stay proportional
  to the thinner bezel; still a solid black pill carrying the small
  white Vo Creations mark, unchanged from the prior round.
- **Real photos replace flat placeholder shapes**:
  - Stage 1 (Sourcing creators): the 4 avatar circles now render
    `team-thienvu-new.jpg` / `team-daniel.jpg` / `team-vincent.jpg` /
    `team-danny.png` (all `public/videos/`) via `next/image` `fill` +
    `object-cover`, cropped into a circle by an inner
    `overflow-hidden` wrapper — the checkmark badge stayed on the
    *outer* (non-clipping) div since it's deliberately positioned
    outside the circle's own bounds.
  - Stage 3 (Accounts warming up): the single avatar circle now renders
    `team-thienvu-new.jpg` (same crop pattern as above).
  - Stage 4 (Posting content): the 3×3 grid now renders `thumb-1.png` /
    `thumb-2.png` / `thumb-3.png` (real showcase-video thumbnail frames
    with creator faces, `public/videos/`), cycled `i % 3` to fill all 9
    cells.
  - `stats-1..4.png` (real analytics dashboard screenshots) were
    considered for stages 5/6 and rejected — they're white-background
    screenshots that would visually clash sitting inside a dark phone
    UI; kept the existing abstract bar-chart/stat-chip UI and gave it
    real color instead (below).
- **Real color replaces monochrome gray**: stage 5's bar chart
  (`from-text/15 to-text/60`, a gray token) → sky blue
  (`from-sky-500/20 to-sky-400/90`). Stage 6's bar chart brightened
  (`from-green/15 to-green/70 → from-green/25 to-green/90`) and its
  three `StatChip`s — previously plain gray text — now take a
  `colorClass` prop: green for Revenue, sky blue for Users, fuchsia for
  Awareness. Deliberately not amber/orange anywhere in either stage —
  this site's amber is reserved for button backgrounds only.
- Reverified all 6 stages by screenshotting each individually (same
  practice as every prior round on this component): every image loads
  (`img.complete === true`, correct `naturalWidth`), no stage overflows
  its `StageWrap`, and the new button/bezel elements don't clip or spill
  outside the card's own layout box at the hero's fixed 1280-1920px
  range.

## topic: faq-restyle — _2026-08-01_

Branch `redesign/agency-only` (still not merged).

- **Heading changed** "Common questions" → "Frequently Asked Questions".
- **Each FAQ item restyled as its own bordered card** (`border
  border-border rounded-2xl px-6 py-5 bg-bg-card`), stacked with a
  `gap-3`, replacing the old flat list where items were separated only
  by a `border-b` divider line. Toggle indicator changed from a bare
  `+`/rotated-45° text glyph to the same glyph wrapped in a small
  circular bordered button (`w-7 h-7 rounded-full border`), which reads
  as a real UI control rather than decorative text.
- **Trimmed from 8 questions to 6.** Two removed:
  - "Do you guarantee views or conversions?" — its answer referenced
    the "1,000,000 organic views or 50% refund" guarantee, which was
    pulled off the page entirely in an earlier round
    (`marketing-2026-06` / `agency-only-redesign`). Left in place, the
    FAQ was actively contradicting the rest of the page. Removed
    outright rather than rewritten — "What happens if creators
    underperform?" already covers the underlying "what if it doesn't
    work" concern without promising a specific guarantee we don't
    offer.
  - "Can I see examples of past campaigns?" — directly redundant with
    the Case Studies section immediately above the FAQ on the page;
    the answer was itself just "see the Results section above."
  - Kept all 6 remaining questions, each answering something genuinely
    distinct and not covered elsewhere: creator count, investment/
    pricing, platforms, campaign start timeline, what happens if
    creators underperform, and how this differs from freelancers.
    `agencyFaqs` in `app/page.tsx` is the source of truth; `faqJsonLd`
    (schema.org FAQPage markup) derives from the same array, so the
    trim and the restyle both automatically apply there too.

## topic: footer-polish — _2026-08-01 (bottom bar simplified)_

Branch `redesign/agency-only` (still not merged). Extends the
`footer-polish` entry above — only the bottom bar changed.

- **Bottom bar simplified to brand + copyright only**, matching
  Athlete's Pen's minimal treatment: removed the Privacy/Terms/Refunds
  link row entirely, leaving a single centered line ("Vo Creations ©
  2026. All rights reserved."). The `/privacy`, `/terms`, and
  `/refund-policy` routes themselves were left untouched in the
  codebase — Vercel/Stripe compliance may still reference them
  elsewhere — this only removes the footer's navigational links to
  them, not the pages.
- The footer's upper "Links" column (Case Studies / Our Team / FAQ's)
  is unrelated and unchanged.

## topic: trusted-by-logos — _2026-08-02 (cut to 10, fomo/Krea added, Makon re-sourced)_

Branch `redesign/agency-only` (still not merged). Supersedes the client
roster in every earlier entry of this topic — the marquee is now a
fixed 10, not 18.

- **`trustedBrands` cut from 18 to exactly 10**, in this order:
  BlackBox AI, Liftoff, fomo.family, Krea AI, Fable, Notta,
  Softr, Aonic, Makon AI. Removed: Causes, Codedex, Cooksat, Dealism,
  Dubbing, Hyperknow, Kicker, Kortix, Tomo, Yorby — their PNGs deleted
  from `public/logos/` (not just dropped from the array) so no orphaned
  assets linger.
- **fomo.family** (`fomo.png`) and **Krea AI** (`krea.png`) are new to
  the strip. Both sourced straight from the live sites, not
  hand-drawn: fomo's wordmark came from `fomo.family`'s own sprite
  sheet (`images/sprite.svg`, symbol `fomo-logo`), Krea's mark from the
  inline `<svg aria-label="Krea Logo">` on `krea.ai`'s homepage. Both
  recolored from their source `currentColor`/brand-color fill to flat
  white (matches the strip's mostly-monochrome convention) and
  rasterized via a one-off Playwright SVG-to-transparent-PNG script
  (loads a local HTML wrapper, screenshots just the `<svg>` element
  with `omitBackground: true`) since no `rsvg-convert`/`cairosvg`/
  `inkscape` was available locally.
- **Makon AI re-sourced from scratch** (`makon.png`, replaces the old
  `makon1.png` which is deleted). The previous file was low-quality;
  the real brand mark turns out to be a panda-face icon, not the
  abstract shape previously used. Pulled both the icon and the
  "Makon" wordmark from `makon.ai`'s own hashed Astro build assets
  (`_astro/logo-mark-ondark.*.svg` / `logo-word-ondark.*.svg` — the
  "ondark" variant, i.e. light-colored for dark backgrounds; "onlight"
  is the wrong one for our site and 404s if you guess the filename
  without the content hash, which the raw homepage HTML has to supply).
  Composited icon + wordmark side by side into one lockup at build
  time (not two separate logo entries) since that's how Makon's own
  site pairs them. One real bug caught before finalizing: the
  wordmark's source path data uses `fill="black"` in the variant
  fetched, which is invisible against this site's dark background —
  had to override those specific paths to `#FFFEFE` (leaving the
  panda's genuinely-black facial details untouched) before it read
  correctly. Verified via the same black-background composite-preview
  technique as fomo/Krea.
- Final roster re-verified live in the browser (marquee scrolled to
  multiple positions, animation frozen via injected CSS, screenshotted)
  to confirm all 10 render and nothing from the removed list survived
  in the DOM.

## topic: trusted-by-logos — _2026-08-03 (full QA pass: colors, domains, sizing)_

Branch `redesign/agency-only` (still not merged). A full audit against
each brand's real official site, triggered by two real bugs: Krea was
rendering icon-only with no readable name, and the strip's sizing was
visibly inconsistent logo-to-logo. Every one of the 10 was re-verified
against its live site before deciding whether to touch it.

- **Two logos were wrong assets entirely, not just wrong color.**
  `liftoff.png` was sourced from `liftoff.io` (mobile ad-tech, blue
  brand) — the actual client is `liftoffrank.com` (a gym-ranking
  fitness app, unrelated company, white rocket-badge icon + "Liftoff"
  wordmark in Figtree). `aonic.png` was a low-res (720×213) wordmark of
  unconfirmed origin; re-sourced at full resolution (1000×295) directly
  from `aoniclife.com`'s own CDN asset (`AONIC_LOGO_BOLD.png`), then
  inverted the near-black ink to white (their site is light-themed with
  no dark-bg variant provided, so inversion is the standard treatment
  for a monochrome wordmark — not an invented color).
- **Krea AI**: was icon-only (the abstract "K" mark), unreadable as a
  company name on its own, exactly as flagged. `krea.ai`'s own header
  is icon-only too (no lockup to copy) and their favicons confirm the
  brand is genuinely black/white with no hidden color, so the fix was
  pairing the existing white icon with a typed "Krea" wordmark (system
  sans-serif — their actual site font, "Suisse Intl", is a paid
  commercial font with no redistribution rights, so it wasn't embedded).
- **fomo.family and BlackBox.AI were already correct.**
  Checked each against its own site (fomo: header nav color +
  app-icon colors both confirm genuine white/near-white brand, no
  hidden color; BlackBox.AI: confirmed monochrome
  white icon+wordmark on their own dark nav). Not touched.
- **Notta upgraded from wordmark-only to icon+wordmark.** Notta's own
  header uses a plain black "notta" wordmark (no icon, meant for their
  light-themed site) — inverted to white for the same reason as Aonic.
  But their favicon revealed a real brand-color asset the header
  doesn't surface: a blue-to-pink gradient rounded-square with a white
  "n", pulled at 128×128 from their own CDN. Composited icon + (now
  white) wordmark into one lockup, matching the Fable/Softr pattern of
  "real color icon + white text" rather than flattening everything to
  white.
- **Makon AI re-checked, left unchanged.** Confirmed their own site
  never shows the icon+wordmark lockup on anything but a white nav
  pill (never picks up the page's purple background), and the only
  on-colored-background glyph they use live is a simplified flat-white
  "Po" mascot badge with no wordmark — neither is a better source than
  the "ondark" hashed asset pair already used (see the 2026-08-02
  entry above), which is a real named dark-background variant Makon
  ships, not an inference from a screenshot.
- **Sizing bug root-caused**: `LogoImage`'s box was `w-[130px] h-14` —
  width- and height-fixed with `object-contain`, so the render height
  actually taken by each logo depended on its own aspect ratio (a
  square icon like old Krea would hit the 56px height ceiling; a wide
  icon+wordmark lockup like Makon's ~5:1 lockup would hit the 130px
  width ceiling first and render at only ~25px tall). That's what
  "some logos look bigger than others" actually was, not a per-file
  export mistake. Fixed at the layout call site (`app/page.tsx`, the
  Trusted By section only — `ResultCard.tsx`'s own `LogoImage` usage
  is a different fixed-chip context and wasn't touched) by switching
  `boxClassName` from `w-[130px] h-14` to `h-9 w-auto`: a fixed-height,
  auto-width box, so `object-contain` always scales by height and
  every logo is height-constrained the same way regardless of aspect
  ratio. Verified with `getBoundingClientRect()` in a live Playwright
  page, not eyeballed: all 10 logos measured exactly 36px tall, widths
  varying naturally from 90px (Fable) to 236px (BlackBox.AI) per their
  real content, same as any real trusted-by strip. Gap spacing
  (`gap-x-10`) was already uniform in the flex track; it only *looked*
  uneven before because the wildly different logo heights made the
  visual rhythm inconsistent, not because the gap value itself varied.

## topic: trusted-by-logos — _2026-08-03 (retina sizing bug: next/image → plain img)_

Branch `redesign/agency-only` (still not merged). The `h-9 w-auto`
fixed-height fix above was verified only at 1x DPR (the default
Playwright viewport) and looked uniform there — but on a real 2x
(retina) display, 4 of the 10 logos rendered visibly smaller than the
other 6, which is what actually prompted this follow-up.

- **Root cause**: `LogoImage` used `next/image`, which auto-generates a
  `srcset` with "1x"/"2x" candidates. On a 2x-DPR display the browser
  divides the chosen candidate's actual pixel dimensions by 2 for CSS
  layout (per the srcset spec — a "2x" resource is expected to have
  double the pixel density). Next's image optimizer never upscales past
  a source file's native resolution, so for the 4 smallest source PNGs
  (`blackbox.png` 390×60, `fable.png` 148×59,
  `softr.png` 124×38 — all comfortably under the 640px width Next
  requests for the "2x" candidate), the browser ended up serving the
  *native* small file but still dividing it by 2 for layout, producing
  an artificially tiny effective CSS size (e.g. softr: native height 38
  ÷ 2 = 19px) that landed **under** the 36px `max-height` ceiling and
  never got scaled back up (`max-height` is a ceiling, not a target).
  The 6 other logos' source files are all large enough (570px+ wide)
  that their "2x" candidate is a genuine double-resolution image, so
  dividing by 2 still leaves them taller than 36px, where `max-height`
  correctly clamps them down to exactly 36px. Confirmed by direct
  comparison: fetching the same file through Next's `/_next/image`
  endpoint returned the untouched native resolution for the 4 small
  files and a proper 640px-wide downscale for the other 6.
- **This is why Notta/Aonic looked "bigger"**: they weren't oversized —
  they were two of the six rendering at the *correct* 36px while
  BlackBox/Fable/Softr were incorrectly shrunk to 19-30px.
  Root-caused, not patched per-file: switched `LogoImage.tsx` from
  `next/image`'s `<Image>` to a plain `<img>` tag (no `srcset`, so no
  DPR-dependent candidate selection — natural-size auto-sizing +
  `max-height` is deterministic at every screen density). Verified via
  `getBoundingClientRect()` in a real 2x-DPR Playwright session (not the
  default 1x that missed this the first time): all 10 logos now measure
  35.98-36.00px tall, a sub-pixel spread from browser rounding, not a
  real difference. Also re-verified visually via cleanly-cropped,
  non-clipped screenshots of all 10 stacked together (the first crop
  attempt used a browser viewport wider than the Trusted By card itself,
  which silently clipped 4 logos via the card's own `overflow-hidden` —
  not a rendering bug, a test-harness mistake, caught by re-checking
  before reporting).
- `LogoImage` is one shared component, so this fix applies everywhere
  it's used, not just Trusted By: `ResultCard.tsx`'s chip usage
  (`boxClassName="h-9 w-[130px]"`, a fixed width+height box, not a
  responsive-height row) also moved from `next/image` to a plain
  `<img>`. That context wasn't exhibiting the retina bug itself (a
  fixed w+h box doesn't have the auto-sizing-meets-srcset interaction
  that caused it), but there was no reason to keep two different
  `<img>`-rendering strategies behind one shared component, and no
  regression risk — these are small local transparent PNGs, not
  LCP-relevant photos, so losing `next/image`'s lazy-loading/
  responsive-optimization isn't a real cost here.

## topic: trusted-by-logos — _2026-08-03 (real fix: normalize icon-height to text cap-height, not just container)_

Branch `redesign/agency-only` (still not merged). The retina/`next.js
srcset` fix above made every logo's *container* height identical
(35.98-36.00px, confirmed with `getBoundingClientRect()`) — but Notta
and Aonic still visibly read bigger than Liftoff/Krea/Softr
after that fix. The container was never the whole story.

- **Root cause, the real one this time**: for every icon+wordmark
  combo logo, the file's bounding-box height was set by whichever
  element was taller — the icon or the text — not by the text alone.
  Measured directly (isolating the icon and text into separate crops
  by finding the vertical gap between them, then reading each crop's
  own tight bbox height): `blackbox`
  1.58, `fable` 2.19, `softr` 1.31, `liftoff` 2.22, `krea` 1.95, `notta`
  0.88, `makon` 0.98. When the *whole* bbox is scaled to fill a fixed
  container height, a logo whose icon is 2x taller than its own text
  (liftoff, krea, fable) ends up with text at roughly half the visual
  size of a logo where icon and text are already close to equal height
  (makon, notta) — identical container, wildly different readable text
  size. `fomo` and `aonic` are word-only (no icon), so their full bbox
  *is* the text, i.e. an implicit 100%-fill ratio — which is why they
  read "full-size" and the icon-heavy ones read smaller by comparison.
  Confirms this was never actually about Notta/Aonic being "too big" —
  they were the ones closest to the correct proportion the whole time.
- **Fix**: rescaled every icon so its height exactly equals its own
  logo's text cap-height (ratio 1.00, confirmed post-fix for all 8
  icon+wordmark logos; `notta` lands at 1.01 from a single rounding
  pixel, not a real gap), then recomposited icon+text with a
  proportional gap and re-trimmed. This is deliberately *not* matching
  each brand's own "native" proportions — BlackBox's real official
  combined-lockup SVG (fetched fresh from blackbox.ai, see below) is
  itself 1.57 icon:text, and that's presumably a legitimate design
  choice by BlackBox's own team. Applying it as-is would have
  reintroduced the same cross-logo inconsistency this fix exists to
  remove, so the 1:1 rule was applied uniformly across all 10 with no
  exceptions, prioritizing strip-wide consistency over any single
  brand's native internal balance.
- **Re-sourced 4 files at proper resolution while fixing this**:
  `blackbox.png`, `fable.png`, `softr.png` were still
  the small original files from an earlier session (313×58, 390×60,
  148×59, 124×38). Raster-editing them directly (crop icon/text,
  resize, recomposite) would have produced a *new* under-resolution
  bug — a first attempt at this exact fix did exactly that: the
  resized-down `fable.png`/`softr.png` output landed at 27px and 29px
  tall, just *under* the 30px display target, and since CSS `auto`
  sizing only shrinks to fit `max-height` and never stretches a smaller
  image up to fill it, those two rendered at their tiny native size
  instead of the target height — the same fundamental "under-resolved
  source" failure mode as the retina bug above, just crossing the
  threshold at 1x instead of 2x DPR this time. Fixed properly by
  re-fetching real, high-resolution vector source for all 4 instead of
  editing the old raster files:
  - `blackbox.png`: `blackbox.ai` ships its ENTIRE lockup (icon +
    "BLACKBOX.AI" wordmark) as one single official SVG
    (`viewBox="0 0 2026 312"`, `color:#F2F2F0`, found directly in the
    page's server-rendered HTML — no live-DOM extraction needed this
    time). Used as the source for icon/text splitting rather than
    reconstructing it by hand.
  - `fable.png`: same pattern — `fable.co` ships one combined SVG
    (`viewBox="0 0 82 33"`, `aria-label="Fable logo"`), extracted live
    (client-rendered SPA) in six verified non-overlapping 600-char
    chunks after an initial attempt with unverified chunk boundaries
    produced a silent duplicate-substring corruption that broke one
    letterform (caught by rendering and visually inspecting before
    trusting it, not assumed correct from the fetch succeeding).
  - `softr.png`: `softr.io`'s official `Logo.svg` (100×48, from their
    Webflow asset CDN, found directly in static HTML) is the combined
    icon+wordmark. Text ships as `fill="#030712"` (near-black, meant
    for their light-themed site) — inverted to white for our dark bg,
    same treatment as Aonic/Notta's wordmarks; the 3-color icon
    (yellow/pink/blue) was left at its real brand colors.
  - All 4 rasterized at a large explicit pixel size (removing/
    overriding any inline `height:Npx` style the source SVG carried,
    which otherwise silently caps the screenshot-based rasterizer's
    output back down to that small size regardless of the requested
    canvas) before the icon/text split + resize, so the final files
    are 148-225px tall — comfortably above any real display target.
- Every one of the 10 final files' icon-to-text ratio and pixel
  resolution was re-verified by script (not eyeballed) after the
  rebuild, and the full strip was re-screenshotted at
  `deviceScaleFactor: 2` and visually compared logo-by-logo before
  reporting this done.

## topic: hero-phone-entrance — _2026-08-03_

Branch `redesign/agency-only` (still not merged). The hero phone
mockup's load-in animation previously did a full 360° rotation
(`phoneEntrance` keyframes in `tailwind.config.ts`, `rotate(0deg)` →
`rotate(360deg)` while scaling up from 50% and fading in) — read as
unprofessional/gimmicky and was removed entirely, not toned down.

- **New phone-shell entrance**: plain settle, no rotation at all —
  fades in while scaling up from 96% and dropping in 10px, landing via
  `cubic-bezier(0.16,1,0.3,1)` (a fast-then-decelerate curve) over
  600ms, replacing the old 1s **linear** spin (linear read mechanical;
  the new curve reads as a soft product-moment "settle").
- **New screen-level intro sequence**, added inside
  `components/HeroStoryCard.tsx` on top of the existing 6-stage
  looping mockup (source → strategize → warm up → post → views →
  revenue), which is unchanged and still runs exactly as before once
  the intro finishes:
  1. **Screen stays black** for the shell's first ~500ms (matches the
     shell-entrance duration) via a `bg-black` overlay `div`
     (`z-30`, full `inset-0`) driven by a new `screen-poweron` Tailwind
     animation (`animation-delay: 500ms`).
  2. **Power-on flicker**: the overlay's opacity runs `1 → 0.92 → 0.08
     → 0.5 → 0` over 650ms — a quick near-full brighten, a small dip
     back down, then fully clear. Opacity-only, no transform, so
     there's no jitter/motion, just a brightness flicker like a real
     display waking up.
  3. **Lockscreen stage** (new `StageLockscreen` component): once the
     power-on animation completes (tracked via a `setTimeout` in JS
     matched to the CSS animation's own delay+duration, not
     independently guessed), a centered Vo mark
     (`/vocreations-mark-white.png`, the same file already used in the
     phone's dynamic-island cutout) + "Vo Creations" + the tagline
     "make them remember." fades in over 700ms, holds for
     `LOCKSCREEN_HOLD_MS` (2200ms), then fades back out — styled
     plain and centered like a real iOS lockscreen, no extra chrome.
  4. **Handoff into the existing loop**: a new `introPhase` state
     (`"poweron" | "lockscreen" | "stages"`) gates the pre-existing
     stage-cycling `setInterval` — it doesn't start until `introPhase
     === "stages"`, so the 6-stage loop can't tick underneath the
     lockscreen. The top progress-bar row (the 6 segments showing
     which stage is active) is also opacity-gated on `stagesActive`,
     since it has no meaning during the lockscreen. Every existing
     stage's `active` prop became `stagesActive && stage === i`
     (was just `stage === i`) — one extra condition, no other change
     to any of the 6 stages' own internals.
- **Verified by measurement, not by eye**: timed screenshots against
  the actual production build (`next build && next start` — the dev
  server's on-demand compile made naive wall-clock timing tests
  unreliable, since first-request compile delay was initially
  misread as a sequencing bug before re-testing against a warmed-up
  prod server) plus `getComputedStyle().opacity` read at multiple
  timestamps for both the overlay and the lockscreen confirmed: overlay
  fully opaque through the 500ms delay, fading per the keyframe
  schedule after; lockscreen opacity genuinely 0 throughout the
  power-on phase (not just visually assumed), fading in once the
  overlay clears, holding at 1, then fading out before the first loop
  stage becomes active. No rotation at any point in the capture.

## topic: hero-lockscreen-passcode — _2026-08-03_

Branch `redesign/agency-only` (still not merged). Extended the hero
phone's lockscreen stage (see `hero-phone-entrance` above) with a
passcode-unlock moment before it hands off to the existing 6-stage
loop — the branding hold (mark + "Vo Creations" + tagline) is
unchanged; a passcode row was added beneath it.

- **Passcode row**: one small underline slot per non-space character
  of `PASSCODE_PHRASE = "make them remember"` (the tagline above it,
  minus the trailing period — a passcode field doesn't type
  punctuation), spaces get a plain wider gap with no underline. Same
  plain sans-serif as the rest of the lockscreen (no monospace/mono
  font swapped in), just small (9px) and bold so it reads as UI chrome
  rather than body copy. Letters fade in above their own underline as
  `typedCount` advances, matching the "typed like a passcode instead
  of numbers" ask.
- **Unlock glow**: a soft white blur bloom (`animate-passcode-unlock`,
  a new Tailwind keyframe — opacity+scale only, no jitter, 380ms,
  same one-shot `both`-fill-mode pattern as `screen-poweron`) renders
  behind the passcode row once typing finishes, standing in for the
  "unlocked" moment the brief asked for instead of a hard cut.
- **Real bug caught and fixed during this build, not shipped**: the
  first version had the parent (`HeroStoryCard`) independently
  `setTimeout` its way from "unlocking" to "stages" after a guessed
  duration (`PASSCODE_PHRASE.length * PASSCODE_LETTER_MS +
  UNLOCK_FLASH_MS`), while `StageLockscreen` separately ran its own
  `setInterval` to advance `typedCount`. Under real per-tick overhead
  (each tick triggers a React re-render, which isn't free, and this
  sandbox's headless Chromium showed that overhead compounding
  noticeably under load — confirmed by direct measurement: 8 of 18
  ticks completed in 1467ms, ~183ms/tick actual against a coded 65ms),
  the interval fell behind the parent's fixed-duration timer. The
  parent moved on to "stages" before typing ever reached the end of
  the phrase — cutting the passcode off mid-word and never firing the
  unlock glow at all. Confirmed as a genuine, reproducible bug (not a
  measurement artifact) via Playwright's `waitForFunction` polling for
  the glow element: it timed out completely (30s) against the
  buggy version, then succeeded immediately once fixed.
- **Fix**: `StageLockscreen` now drives its own typing loop off
  elapsed wall-clock time (`Date.now()` delta each
  `requestAnimationFrame`, not a naive per-letter `setInterval` tick
  count) — self-correcting against drift instead of compounding it —
  and signals the parent via an `onUnlocked` callback once typing has
  *actually* finished (plus the flash duration), rather than the
  parent guessing when that will be. The parent's own timer now only
  covers the two genuinely fixed-duration phases (poweron→lockscreen,
  lockscreen→unlocking); the unlocking→stages transition has no
  timeout of its own at all, so it structurally cannot fire early
  regardless of how slow or fast the browser's timers run.
- Total passcode-to-unlock time is nominally ~1.55s (18 chars ×
  65ms + 380ms flash), inside the requested 1.5-2s budget; because the
  transition is now callback-driven rather than time-boxed, actual
  wall-clock duration will vary slightly by device/browser speed —
  intentional, since the alternative (a hard timeout) is the exact
  bug described above.
- Verified after the fix: `waitForFunction` finds the unlock-glow
  element (previously never appeared); the full phrase
  (`"makethemremember"`, all 16 non-space characters, correctly
  ordered) is present in the DOM before the phase ever advances;
  zero console errors/warnings across a full played-through sequence
  in real Chromium; a plain page reload with no automation-driven
  timing at all landed a clean screenshot of the complete phrase fully
  typed into the passcode row, matching the design intent exactly.

## topic: result-card-uniform — _2026-08-04_

Branch `redesign/agency-only` (still not merged). Every case study card
now matches the plain style of the original cards (Liftoff/Aonic)
— logo, total views stat, timeframe/creators line, and "Click for full
case study" link. No card shows challenge/approach/result prose anymore.

- Removed `challenge`, `approach`, and `result` from `ResultCard`'s
  props interface and its expandable-detail rendering entirely (not
  just stopped passing them) — `components/ResultCard.tsx` no longer
  has any code path that renders that kind of text, so it can't
  silently come back on a future card. The 4 cards that had this prose
  (Fable, BlackBox AI, Makon AI, Codédex) had it deleted at the call
  site in `app/page.tsx`; their expanded state is now the factual
  `miniStats` grid only, same as the other 3.
- `Codédex`'s `company` prop corrected from `"Codedex"` to `"Codédex"`
  (the real brand name, with the accent) to match the actual logo now
  in use and the alt text derived from it.

## topic: result-card-logos — _2026-08-04_

Branch `redesign/agency-only` (still not merged). Full logo audit of
all 7 case study cards, triggered by two broken logos: `Makon AI` was
still pointing at `/logos/makon1.png` and `Codédex` at
`/logos/codedex.png` — both files were deleted during the Trusted By
cleanup (2026-08-02/03, see the `trusted-by-logos` entries) since
neither brand is in that strip, but nobody had gone back to fix the
two case-study cards that still referenced them. Both were rendering
as broken images.

- **Makon AI**: repointed to `/logos/makon.png` — the real panda-mark +
  wordmark lockup already sourced from makon.ai's own "ondark" assets
  for the Trusted By strip (see `trusted-by-logos`, 2026-08-02). No new
  sourcing needed, just fixing the stale path.
- **Codédex**: had no asset in `public/logos/` at all (never re-sourced
  after the original file was deleted), so this one needed fresh
  sourcing, not just a path fix. Icon is their real gold-coin mark
  (`coin-cropped.png`, 907×1033, fetched directly from codedex.io's own
  site — a classic pixel-art coin, not a stand-in). Their actual
  wordmark font (`PixelGridM`, confirmed via `getComputedStyle` on the
  live site) is a proprietary/custom font with no redistribution
  rights, so "Codédex" is set in "Press Start 2P" instead — a free
  Google Font in the same 8-bit-pixel spirit as their whole brand
  (matches the precedent from `hero-lockscreen-passcode`/`Krea`: use
  the real font when it's free, a thematically-close free substitute
  when it isn't). Same icon-height-to-text-cap-height 1:1 normalization
  applied as every other logo re-sourced this cycle (icon was 1.63:1
  before, corrected to 1.00).
- **The other cards' logos** (Liftoff, Aonic, Fable,
  BlackBox AI) were already correct — same shared `public/logos/*.png`
  files already fixed for real brand colors and 1:1 icon/text ratio
  during the Trusted By logo work, since `ResultCard` and the Trusted
  By marquee draw from the same directory. No changes needed.
- **Sizing**: confirmed `ResultCard.tsx` was already using the shared
  `LogoImage` component (not a separate/unfixed one) — but its own
  `boxClassName` was still the old fixed `w-[130px]` **and** `h-9`,
  the exact width+height-both-fixed pattern that caused the Trusted By
  inconsistent-height bug in the first place (see `trusted-by-logos`
  sizing entries). Dropped the fixed width (`h-9 w-auto`, matching the
  Trusted By fix's technique, kept at the card's own existing 36px
  scale rather than the marquee's smaller 30px since this is a bigger,
  more prominent placement). Verified via `getComputedStyle` in a live
  page, not eyeballed: all 7 logos now measure 35.99-36.00px tall,
  widths varying naturally from 122px (Aonic) to 343px (BlackBox.AI)
  per their real content.

## topic: showcase-tiktok-reliability — _2026-08-04_

Branch `redesign/agency-only` (still not merged). The "Content that
converts and goes viral" carousel's 3 TikTok embeds were 403ing on raw
`*.tiktokcdn-us.com/.../video/tos/...` CDN URLs on every page load,
flooding the console and reading as a stuck/broken page.

- **Root-caused before touching anything**: full `grep` audit of
  `app/` and `components/` found zero raw CDN URLs or `<video src>`
  hotlinking anywhere in this codebase (the one `<video>` tag that
  existed, in a dead `VideoPlaceholder.tsx`, was unused — see below).
  `TikTokEmbed.tsx` was already using the correct official
  `<blockquote class="tiktok-embed">` + `embed.js` pattern. So the
  raw CDN URLs in the console were never something *our* code
  requested directly — they're what TikTok's own official embed
  iframe (`tiktok.com/embed/v2/{id}`) legitimately fetches
  internally once `embed.js` converts the blockquote.
- **Proved the 403 is upstream, not ours, before accepting that as the
  explanation**: fetched TikTok's real oEmbed API
  (`tiktok.com/oembed?url=...`) for one of the 3 videos, got back
  their exact official embed HTML (confirms the video is genuinely
  meant to be publicly embeddable), pasted that HTML verbatim onto a
  bare static page on a plain Python `http.server` — zero React,
  zero Next.js, zero of this repo's code involved — and reproduced
  the identical 403s and `ERR_ABORTED` failures on the same
  `video/tos/` CDN paths. Also re-tested with basic anti-bot-detection
  evasion (spoofed `navigator.webdriver`, real Chrome UA) in case this
  was simple headless-browser fingerprinting; the 403s persisted
  regardless. This is a TikTok-side embed/CDN reliability issue,
  reproducible with their own unmodified official markup — not
  something fixable by changing how we embed, because we were already
  embedding correctly.
- **What was actually fixable, and is the real fix**: the old
  `TikTokEmbed.tsx` auto-loaded all 3 TikTok iframes on component
  mount (no gate), unlike `InstagramEmbed.tsx` and `YouTubeEmbed.tsx`,
  which both already click-to-load. That meant every visitor hit
  TikTok's flakiness immediately and simultaneously on every page
  load, which is what was actually flooding the console and making
  the page feel stuck — not a bug in the embed markup itself.
  `TikTokEmbed.tsx` now matches the same click-to-load pattern:
  renders a lightweight placeholder (play button + label + "View on
  TikTok" link, `bg-black` — no hotlinked thumbnail, since TikTok's
  oEmbed `thumbnail_url` is itself a short-lived signed URL and
  hardcoding it would just be the same expiring-URL problem one
  layer up) until clicked, then injects the real
  `<blockquote>`/`embed.js`. Confirmed via a live Playwright run:
  zero TikTok blockquotes/iframes exist in the DOM, zero console
  errors, zero failed requests on a full page load — the 403s (and
  the `accelerometer` permissions-policy violation, which comes from
  TikTok's own iframe once it loads, not anything in this repo's
  headers — confirmed no CSP/Permissions-Policy is set anywhere in
  `next.config.mjs`/`middleware.ts`, and the same violation reproduces
  on the zero-header bare static-page test above) now only occur if
  and when a visitor actually clicks to play, not for everyone by
  default. Markup was also brought in line with TikTok's real
  oEmbed-API HTML output while touching this (`data-embed-from`,
  populated `<section>` fallback content instead of empty) as a
  correctness cleanup, though that alone does not change the CDN
  reliability, only the click-gate does.
- **Audited every embed in the carousel per the request, not just
  TikTok**: `InstagramEmbed.tsx` uses Instagram's own sanctioned
  `/embed` iframe endpoint for the click-to-load preview, then the
  official `blockquote.instagram-media` + `embed.js` on click —
  correct. `FacebookEmbed.tsx` uses Facebook's official
  `plugins/video.php` iframe endpoint — correct. `YouTubeEmbed.tsx`
  uses `youtube-nocookie.com/embed/` on click plus `img.youtube.com`
  for thumbnails (YouTube's own public, sanctioned, non-expiring
  thumbnail CDN — not the same failure class as TikTok's signed
  URLs) — already the most robust of the four, unchanged. No other
  raw-CDN-hotlinking pattern found anywhere else in the codebase.
- **Deleted `components/VideoPlaceholder.tsx`** — a completely unused
  (zero imports anywhere) dead component that rendered a raw
  `<video src={src}>` tag directly. It wasn't wired to anything and
  wasn't the source of this bug, but it's exactly the anti-pattern
  this fix exists to avoid, sitting in the codebase where a future
  change could plausibly resurrect it by mistake. Removed rather than
  left as a "ticking time bomb," per the audit ask.

## topic: result-card-logos — _2026-08-04 (sized down to modest)_

Branch `redesign/agency-only` (still not merged). Extends the
2026-08-04 `result-card-logos` entry above (which fixed the two broken
logos and switched `ResultCard`'s `LogoImage` box from fixed
`w-[130px] h-9` to `h-9 w-auto`, matching the Trusted By fix's
technique). All 7 logos were already rendering at an identical height
at that point, but 36px read as too heavy/dominant next to the card's
small text labels (10-12px "TOTAL VIEWS" / timeframe copy) — sized
down to `h-7` (28px), close to Trusted By's own 30px scale. Same
technique (fixed-height, auto-width, `object-contain`), just a more
modest value for this larger card context. Verified via
`getComputedStyle` in a live page: all 7 logos now measure 27.98-28px
tall, not eyeballed.

## topic: hero-stat-users-converted — _2026-08-04_

Branch `redesign/agency-only` (still not merged). The "30+ / BRANDS
SCALED" hero stat replaced with "5M+ / USERS CONVERTED" — same
`StatCounter` mechanism as the other three (`target: 5, format: (n) =>
\`${n}M+\`), counts 0→5 on scroll-into-view like the rest, label
lowercased in source ("Users converted") since the `uppercase` CSS
class handles the display casing, same as every other stat.

## topic: hero-cta-hierarchy — _2026-08-04_

Branch `redesign/agency-only` (still not merged). The hero's two CTAs
("Let's Talk" / "See results") used the identical outline-pill style,
no visual hierarchy between primary and secondary action. "Let's Talk"
(the hero only — `components/CTABlock.tsx`'s own default "Let's Talk"
button and any other page's copy of this button were not touched, this
was scoped to the hero specifically) now matches the nav's solid
"Book a call" treatment: `bg-white text-black`, same
shadow-on-hover/lift-on-hover pattern. The V-mark icon inside the
button switched from `/vocreations-mark-white.png` to the already-
existing `/vocreations-mark-black.png` (white icon on a now-white
button background was invisible). "See results" is untouched, still
the outline pill — it's now visibly secondary by contrast rather than
matching CTA weight for weight.

## topic: hero-lockscreen-passcode — _2026-08-04 (legibility fix)_

Branch `redesign/agency-only` (still not merged). Extends the
2026-08-03 `hero-lockscreen-passcode` entry. The passcode row's text
was plain white directly on the phone shell's diagonal gradient sheen
— legible while the gradient happened to sit dark behind it, but lost
contrast wherever the gradient ran light, which meant it wasn't
reliably readable in a static screenshot (only really worked "in
motion" when the gradient's bright band wasn't currently behind the
text). Wrapped the whole passcode row (both the letters and the
underline dashes) in its own `bg-black/45` scrim
(`rounded-lg px-3 py-1.5`) — this guarantees contrast against a known,
fixed-darkness background regardless of what the shell gradient is
doing at any given moment, in motion or in a still frame. Underline
dash opacity also bumped `white/35` → `white/50` while touching this,
same reasoning. Verified by catching a live frame mid-typing via
Playwright `waitForFunction` (not guessed/eyeballed): the full phrase
renders crisp and clearly legible against the scrim.

## topic: darkveil-cream-tint — _2026-08-04_

Branch `redesign/agency-only` (still not merged). Reintroduced a
subtle cream (`#F7F0DD`) tint to `components/DarkVeil.tsx`'s ambient
WebGL background (`app/layout.tsx`) — not the old dramatic cookies-
and-cream palette from before the black-and-white conversion, just
enough that the site doesn't read as a fully generic grayscale
template. `tint={[0.9686, 0.9412, 0.8667]}` (the hex normalized to
0-1), `tintAmount={0.8}` (not DarkVeil's own default of `1.0`, and not
the first value tried, `0.4` — that first attempt was verified via
actual pixel sampling on a real screenshot, not eyeballed, and
produced only a ~2-4/255 R-vs-B channel spread even at the pattern's
brightest points, imperceptible in practice; `0.8` was re-measured the
same way and lands closer to a 4-5/255 spread, better without
overshooting). Cream is an inherently low-saturation color, so even at
higher `tintAmount` values the resulting spread stays modest — this
isn't a return to a saturated warm palette, just a faint, verified-not-
assumed warm cast. `DarkVeil` renders once, sitewide, from `layout.tsx`
(not hero-scoped), but reads most strongly behind the hero specifically
since every section below it sits on its own opaque/near-opaque card
background that mostly covers this layer — the practical effect is
concentrated where it was asked for even though the prop change is
technically global.

## topic: hero-story-card-stats-update — _2026-08-04_

Branch `redesign/agency-only` (still not merged). Five content updates
to `components/HeroStoryCard.tsx`'s stage loop, mostly to keep its
numbers consistent with other stats already updated elsewhere on the
page (hero stats, FAQ) rather than left stale/inconsistent.

- **Sourcing creators: 2 rows → 4 rows (10 → 20 avatars).** Only 14
  genuinely distinct real creators exist across this site's entire
  showcase pool (11 Instagram + 3 TikTok in `app/page.tsx`'s
  `showcaseVideos` — the 1 Facebook reel and 2 YouTube Shorts don't
  expose a fetchable creator avatar the same way Instagram/TikTok
  embed responses do). Sourced 4 new real avatars (`ig-8` through
  `ig-11-avatar.jpg`, same interception technique as the rest — from
  Instagram posts already referenced in `showcaseVideos` that hadn't
  had an avatar captured yet: `DTRCvh2E1Lu`, `DUMI_NwD0Xa`,
  `DWtNDXqjl3I`, `DXzgEEwRXm2`) to reach 14 distinct, then repeated the
  first 6 to fill the remaining slots rather than invent/hotlink
  placeholder faces — positioned 14+ slots away from their originals
  (2+ full rows down) so no repeat reads as an adjacent duplicate in
  the rendered grid. **Real bug caught while extending this**: the
  per-avatar checkmark stagger (`300 + i*180ms`, tuned for 10 items)
  would have put the last checkmark's pop-in past `STAGE_MS` (2800ms)
  entirely for 20 items — recomputed to `150 + i*95ms` so the last one
  (i=19) settles by ~2355ms, preserving roughly the same buffer before
  the stage advances that the original had. Verified by sampling
  checkmark opacity at multiple points during a live stage cycle (not
  just checked once) — 6/20 visible at ~730ms, 15/20 at ~1546ms,
  consistent with the new formula, correctly reset to 0 when the stage
  cycles away.
- **Posting content**: the stage's monthly volume line was raised to match that day's FAQ. That volume claim was removed later. See topic: no-video-count-2026-10.
- **Revenue & growth**: revenue $42K→$250K, users 28K→5M+ (format
  changed from `${n}K` to `${n}M+` to match the hero's own "5M+ users
  converted" stat, not just the number), awareness +64%→+150%.
- **Accounts warming up (Thienvu's profile)**: followers now animates
  0→70K+ over the stage's `useCountUp` (was a static "0", with an
  explicit prior DECISION explaining that was intentional — "day one
  of warm-up, nothing earned yet"). That rationale is superseded: 70K+
  matches Thienvu's real bio stat in the Team section ("Grew his own
  IG past 70K followers"), so this stage now reads as his actual
  account rather than a literal day-one snapshot. Comment updated to
  reflect the new reasoning, not left contradicting the code.
- **Views & engagement**: views "3.8M" → "1B+", now using the exact
  same convention as the hero's own primary stat (`app/page.tsx`
  `heroStats[0]`) — counts 0→1000 displayed as raw "M+", swaps to
  "1B+" only on the last frame, since there's no honest literal count
  for a billion. Previously this stage used a different one-decimal
  "3.8M" display convention; now it matches the hero stat's mechanism,
  not just its final number. Engagement 5.1% → 12.4%.
- All 5 changes verified against a live production build (`next
  start`, not `next dev`) via direct DOM/text inspection at each
  stage's active window, not eyeballed or assumed from source reading
  alone; zero console errors across a full stage-cycle watch (the one
  404 present is the pre-existing, expected Vercel Analytics script
  that only resolves on an actual Vercel deploy).

## topic: result-card-numbers-update — _2026-08-04_

Branch `redesign/agency-only` (still not merged). Case study view
counts and a couple of expanded `miniStats` rows updated in
`app/page.tsx` — content-only, no `ResultCard.tsx` component changes
needed (its `miniStats.length === 3 ? "md:grid-cols-3" :
"md:grid-cols-4"` grid logic already handles either count).

- Liftoff 151M+→170M+, Fable 25.4M→25M+,
  BlackBox AI 11.5M→15M+, Makon AI 10.2M→11M+ (both the card's top
  `views` stat and the matching entry inside `miniStats` updated
  together, same as the existing pattern on every other card — Aonic
  and Codédex's view counts were left untouched, not asked for).
- Fable's expanded row dropped the "180 / Videos" stat (kept Creators,
  Total views, Days — 4 items → 3, grid auto-adjusts to 3 columns).
- Makon AI's and Codédex's expanded rows both dropped the "Gen Z /
  Audience" stat (Makon kept Views/Creators/Days; Codédex kept
  Views/Platforms/Days).
- Order comment ("Ordered by view count, highest to lowest") still
  holds after these changes without reshuffling any card's position:
  170/70/31/25/15/11/10M+, still strictly descending.
- Verified against a live page (not just source read): clicked every
  one of the 7 cards open and dumped each expanded miniStats row's
  actual rendered text, confirmed each stat present/absent exactly as
  specified; zero console errors.

Same-day follow-up (two small fixes to the above):

- Codédex's "4 / Platforms" `miniStats` entry relabeled to "4 /
  Creators" — a semantic change, not a copy fix: the "4" now
  represents creator count, not platform count (value itself
  unchanged).
- Fable's `miniStats` order swapped so "25M+ / Total views" leads and
  "3 / Creators" is second; "30 / Days" stays last, unchanged.
- Verified live: rebuilt (`rm -rf .next && npm run build`), restarted
  dev server, dumped both cards' expanded stat-box text directly from
  the DOM (`["25M+Total views","3Creators","30Days"]` and
  `["10M+Views","4Creators","60Days"]`), zero console errors.

## topic: mentorship-precall-redirects — _2026-08-04_

Found during final pre-merge QA (full visual pass across every section
before merging `redesign/agency-only` into `main`): `next.config.mjs`'s
redirect list had entries for `/about`, `/creators`, `/roi`, `/blog`
(the `single-page-site` consolidation) but nothing for `/mentorship`
or `/pre-call`, even though both routes were deleted outright as part
of `agency-only-redesign`. `/mentorship` was the site's primary funnel
page before this redesign, so any existing backlink, ad, or bookmark
pointing at it would have 404'd once this branch went live instead of
landing on the homepage.

- Added two permanent (308) redirects, `/mentorship` → `/` and
  `/pre-call` → `/`, matching the existing pattern used for the other
  dropped routes.
- Verified locally against a production build (`next start`, not
  `next dev`): `curl -w "%{http_code} -> %{redirect_url}"` against
  `/mentorship` and `/pre-call` both returned `308` to `/`; `/about`
  spot-checked alongside to confirm the existing redirects still work
  unchanged.

## topic: seo-metadata-refresh — _2026-08-04_

`app/layout.tsx`'s root metadata (`description`, plus `openGraph` and
`twitter` descriptions) still cited "180 talking-head videos across 4
platforms" and "10-14 days" — stale figures left over from before this
session's redesign work, out of sync with the current hero stats
(1B+ views, 500+ trained creators) and the phone mockup's posting
stage (see `hero-story-card-stats-update`). The monthly volume line on
that stage was removed later. See topic: no-video-count-2026-10. `<title>`'s
`default` was already correct ("Vo Creations: UGC Agency for Startups
& Consumer Apps") and untouched.

- New description everywhere it appears: "Vo Creations builds and
  runs your in-house UGC program — 1B+ views generated, 500+ trained
  creators, across TikTok, Instagram, YouTube, and Facebook." The
  monthly volume clause that used to sit in this sentence was removed
  later. See topic: no-video-count-2026-10.
- Used the *exact same string* for `metadata.description`,
  `openGraph.description`, and `twitter.description` rather than
  three independently-worded variants — guarantees Google's search
  snippet and social-share previews (iMessage/Slack/Twitter) can never
  drift out of sync with each other again. `openGraph.title`/
  `twitter.title` left as the branded "Vo Creations: Make Them
  Remember." tagline, unchanged (title mismatch across surfaces isn't
  the problem being solved here, stat mismatch was).
- Verified against a production build (`next start`), not just source:
  curled the rendered HTML and grepped the actual `<title>`,
  `<meta name="description">`, `og:title`, `og:description`,
  `twitter:title`, `twitter:description` tags to confirm the live
  markup matches, not just the source file.

## topic: case-studies-lock — _2026-08-11_

Requested change: gate the RESULTS section's actual proof (logos, view
counts, miniStats) behind a blur so the section still communicates "we
have real, undeniable results" without giving away the specific
numbers/clients for free — the "book a call to see results" pitch only
works if the results aren't already fully visible on the page.

- `ResultCard.tsx` gained a `locked` prop: when true, the logo/company
  name and the views/viewsSub block get `blur-md` + `select-none`, and
  the card's click-to-expand is disabled entirely (no `open` state,
  no "Click for full case study" hint) — nothing legible to reveal
  behind a blur, so the interaction affordance was removed rather than
  left dangling.
- New `components/CaseStudiesLockOverlay.tsx`: **one** overlay for the
  whole locked stack, not one per card — absolutely positioned over a
  `relative` wrapper around all 7 `ResultCard`s in `app/page.tsx`'s
  `RESULTS` section. A per-card overlay would've repeated the same
  "book a call" sentence 7 times in one scroll; a single overlay reads
  as one section-level gate. Section header ("Case Studies" label +
  "Undeniable impact." heading) sits above the wrapper, outside the
  overlay, so it's never obscured.
- Overlay `href` is the same booking link hardcoded in `Nav.tsx`,
  `Footer.tsx`, and this page's other CTA
  (`https://calendar.app.google/8x72A8nxr3gQpVfx7`) — copied verbatim
  rather than newly invented, so this CTA lands on the identical
  Google Calendar scheduling page as every other "Book a call"/"Let's
  Talk" button on the site. Opens in a new tab (`target="_blank"`),
  matching `CTABlock.tsx`'s existing pattern.
- Verified: `tsc --noEmit` clean, `next build` succeeds, and a running
  dev server confirmed visually — card shapes/spacing still read as 7
  distinct cards through the blur, logos/numbers are unreadable, the
  overlay CTA opens `calendar.google.com/.../AcZssZ0a7...` (the real
  Vo Creations Agency Discovery booking page) in a new tab.

## topic: seo-aeo-2026-10 — _2026-10-18_

An SEO/AEO audit (October 17, 2026) found zeros in the server HTML, FAQ answers only in JSON-LD, `/blog` and `/mentorship` still indexed while 308-redirecting home, no public case-study URLs, and Instagram embed iframes loading on first paint.

- **Stats.** `useCountUp` gained `ssrFinal`. Hero counters and the phone-stage counters initialize at the real target, so the HTML contains `1B+`, `5M+`, `500+`, and `10-14` before any animation. The count still replays from 0 after the trigger flips true.
- **FAQ.** Questions are `<details>`, so the answer text is in the server HTML. The copy is still the `agencyFaqs` array that feeds FAQPage JSON-LD.
- **`/blog`.** Git history (`cef622f`, July 30, 2026) deleted a real blog: an index titled "UGC Insights & Strategy Blog" and one post, "Why Text-On-Screen UGC Is Killing Your App Growth", at `/blog/text-on-screen-ugc` (March 2026, Thienvu Vo). Restored both in the current dark site, with the same article copy. The slug Google had indexed (`/blog/why-text-on-screen-ugc-is-killing-your-app-growth`) never existed as a route. It now redirects to the real post. Proof clips link out to the original Instagram posts instead of autoplaying the self-hosted mp4s.
- **`/mentorship`.** The deleted page (`541b3de`, July 30, 2026) was a creator-enrollment funnel ("Get paid to create content for real brands"), light theme, Calendly, not the agency offer. Restoring it would republish a retired product. It now returns **410** from `app/mentorship/route.ts` instead of redirecting to the homepage. `/pre-call` stayed a homepage redirect: it was only the funnel's booking step.
- **Case studies.** Public Notion pages were fetched and republished at `/case-studies/fable` (10M+ organic views, 3 weeks, 3 creators; published January 8, 2026) and `/case-studies/cluely` (20M+ views, 20,000+ conversions, 600+ videos, 2 months; published November 18, 2025). The Fable page also states the homepage card's later 25M+ / ~30 day figure without merging the two. Cluely's Notion summary says 5 creators and its approach section says 6. Both are on the page. Those two cards are unlocked and linked. The other cards stay blurred behind the existing overlay. `/campaigns/maxxd` was already a real page and is linked from the index.
- **Embeds and images.** Instagram no longer mounts an iframe until click. Facebook matches that. TikTok was already click-to-load and now uses the local thumbnail. `next/image` device sizes stop at 1920. `team-thienvu-new.jpg` was 6000×4000 (~8.6 MB) and is now 1600×2400. `tiktok-jacobw-thumb.jpg` was 2160×3840 and is now 1080×1920. Team photos set an explicit `sizes`. Logo PNGs taller than the 30px marquee were downscaled only when the file got smaller (Notta 2090×392 to 512×96, and the same treatment for the other oversized wordmarks). `LogoImage` stayed a plain `<img>` and gained `loading="lazy"`.
- **On-page.** The H1 keeps "make them remember." and adds "UGC agency for AI startups and consumer apps." A program section uses only figures already on the page ($30K/month, 90 days, 1B+, 500+, 50+ campaigns, 10-14 days). A monthly video count that was on the page then was removed later. See topic: no-video-count-2026-10. Meta description, Open Graph, and Twitter descriptions are the same string, 110 characters.
- **Schema.** Daniel Yun is a second `founder` (Co-Founder, LinkedIn `danielyun27`, the URL the audit already observed). `sameAs` is only `x.com/VoCreationsUGC` and `linkedin.com/company/vocreations`. Personal Instagram, TikTok, and YouTube were removed. `@vocreationsugc` was not added: Instagram returns a page for unknown paths, and no fetch confirmed the account. A `Service` node offers UGC content and UGC ads from $30,000/month.
- **Housekeeping.** `/llms.txt`, `/favicon.png` copied from `app/favicon.png` into `public/`, `og:url`, `twitter:site` `@VoCreationsUGC`, alt text on images that had none, sitemap lastmods for the new and restored URLs plus `/campaigns/maxxd` and `/refund-policy`, and `app/not-found.tsx`.

## topic: seo-aeo-2026-10 — _2026-10-19_

The site owner reversed the case-study publication from the same day. Named proof stays gated. This entry supersedes the case-study bullet above.

- Homepage `ResultCard`s are all `locked` again, in the previous order (Liftoff, Aonic, Fable, BlackBox AI, Makon AI, Codédex), inside one `CaseStudiesLockOverlay`. The Fable card has no `href`. The Cluely card that was added for the public page is gone. The section intro is "Click any card for the full story." again. `ResultCard` dropped the unused `href` prop.
- `app/case-studies/` (index, Fable, Cluely) was deleted. Those URLs 404. No redirect was added.
- `/llms.txt` no longer names Fable, Cluely, or Maxxd, and no longer links `/case-studies`. The program section never named a client, so that copy stayed. Footer "Case Studies" points at `/#results` again. The sitemap dropped `/case-studies`, `/case-studies/fable`, `/case-studies/cluely`, and `/campaigns/maxxd`. `/campaigns/maxxd` itself was left as it was before this PR, with no new links to it.

## topic: pricing-2026-10 — _2026-10-19_

Daniel raised the minimum deal from $30K/month to $50K/month. The 90-day minimum, month-to-month billing, separate creator bonuses, and no-refunds terms stayed.

- The investment FAQ answer now says campaigns start at $50K/month. FAQPage JSON-LD is built from that same `agencyFaqs` array, so the visible answer and the schema match.
- The program section says $50K a month. `/llms.txt` says $50K/month.
- The Service offer `price` and `minPrice` are `50000` USD per month, and the offer description says $50K/month.
- The meta description does not state a price, so it was left as the existing 110-character string.

## topic: brand-system-2026-10 — _2026-10-19_

The homepage and shared chrome were restyled to the designer's LinkedIn banner. Content, gated case-study cards, the SEO fixes, and the $50K floor stayed.

- Tokens are `#060606` background, `#fbfbf9` display, `#f5f5f3` body, `#efefed` supporting lines, `#ffffff` strong, `#bdbdb8` for the hero period, and `#8a8a86` for dim rules and labels. Green, red, and the leftover amber chart stroke were pulled back to that scale. Client logos in the marquee were left as supplied.
- `next/font` loads Inter and Inter Tight. Display headings use Inter Tight 800, line-height 0.9, tracking about -0.045em. Supporting lines use Inter 500, line-height 1.3, with `font-feature-settings: "ss01", "cv11"`. The faux text-stroke on extrabold type was removed.
- The hero is the approved lockup: "The in-house UGC agency backed by elite mentorship" inside the H1, then "make them remember." with the period in `#bdbdb8`, a 40×1 hairline, and "The team behind **1B+** views". The phone mock is not in the hero. The four stat counters still render their final values in a row under the hero so the server HTML keeps `1B+`, `5M+`, `500+`, and `10-14`.
- The chrome VO is `public/brand/vo-chrome.webp` (about 46KB) and `public/brand/vo-chrome.avif` (about 26KB, with alpha), served with `next/image`. The attached `mono8_crop.png` was not in the workspace, so the mark was shaded from the supplied `logo-hq.svg` (`public/brand/vo-logo.svg`) into a transparent silver render at 840px wide. The nav and footer use that SVG.
- DarkVeil remains the silk behind the page, desaturated to white instead of cream. `VeilBackground` paints a static CSS silk always, and starts the WebGL loop only above 767px, without reduced motion, and only after idle. A tiled grain PNG at 12% opacity sits over that field.
- `public/og-image.png` was regenerated at 1200×630 in the same lockup. The root Open Graph and Twitter images already pointed at that path.

## topic: brand-system-2026-10 — _2026-10-19_

The real `mono8_crop.png` arrived after the first restyle. It already had a transparent background, so it replaced the shaded SVG mark.

- Exported at 900×1090: `public/brand/vo-chrome.webp` (about 83KB) and `public/brand/vo-chrome.avif` (about 36KB), both with alpha. Phones load `vo-chrome-sm.webp` (384px, about 18KB). The hero uses a `<picture>`, not `next/image`: without an AVIF/WebP Accept header the optimizer returned a JPEG and the transparent mark disappeared into the black field, and `decoding="async"` held the mobile LCP. The phone file is WebP, not AVIF. The img stays `loading="lazy"`, same as the mark that scored 96, so it is not fetched at high priority ahead of the type. Nav and footer still use `vo-logo.svg`.
- Desktop hero is two columns inside the nav container: lockup on the left, 380px chrome on the right. Each headline line is `whitespace-nowrap`, so it stays "make them" / "remember." The proof line is nowrap too. The old `max-w-[18em]` column was what forced a third line.
- Open Graph image regenerated with this render.

## topic: brand-profiles-2026-10 — _2026-10-26_

Daniel confirmed the brand Instagram is `https://www.instagram.com/vo.creations/` and the brand X is `https://x.com/VoCreationsUGC`. This supersedes the 2026-10-19 note that left Instagram out of `sameAs` because `@vocreationsugc` could not be verified.

- Organization `sameAs` in `app/layout.tsx` keeps `https://x.com/VoCreationsUGC` and `https://www.linkedin.com/company/vocreations`, and adds `https://www.instagram.com/vo.creations/`.
- The Profiles section of `public/llms.txt` lists the same three URLs.
- The nav and footer still have no social-link row. That row was removed on purpose (`topic: in-house-positioning`, `topic: footer-polish`), so the confirmed Instagram URL was not turned into a new icon.

## topic: blog-aeo-2026-10 — _2026-10-28_

The blog was rebuilt around one article template so posts can be cited cleanly. Four new essays were added. Named case studies stayed gated. No client names, quotes, or third-party price cards were added.

- `components/blog/Article.tsx` renders the direct answer, table of contents, author byline and bio, an always-visible "Questions people ask" block, three internal links, and a call-to-action that books a call or jumps to the blurred results. The same FAQ array feeds FAQPage JSON-LD. BlogPosting (author as Person, datePublished, dateModified) and BreadcrumbList sit in one `@graph`.
- The index lists every post with a category and a read time. `app/sitemap.ts` emits each post with `lastmod` from `dateModified`. `public/llms.txt` lists the posts and adds Who we serve, When to use us, and Not a fit.
- Marketplace and freelancer pricing is described qualitatively. The only dollar figure treated as fact is Vo Creations' own: campaigns start at $50K/month, creator bonuses separate, 90-day minimum, no refunds. The older text-on-screen essay kept its existing campaign figures and dropped an unsourced "$10B to $35B" market line rather than restating it.

## topic: creator-count-2026-10 — _2026-10-29_

Daniel raised the public creator count from 500+ to 1000+. The pitch line is "1000+ vetted in-house creators trained through mentorship".

- `public/llms.txt` uses that full line. The program paragraph on the homepage uses it too.
- The root description, Open Graph description, and Twitter description share one string, so they all say "1000+ creators". The full sentence does not fit that short description.
- The hero stat target changed from 500 to 1000. The label stays "Trained creators", so the chip reads "1000+".
- Older decision entries that quote the previous "500+" copy were left as history. View totals such as 500M+ and the $500 mentorship trial were not part of this count.

## topic: drop-client-logo-2026-10 — _2026-10-29_

One client was removed from the Trusted By marquee and from the locked case-study stack, including that card's view stat. The logo file was deleted. The other case-study cards were left as they were, and the stack reflows in the same column.

## topic: case-studies-lock — _2026-10-29_

The locked homepage cards were still shipping real proof in the HTML. Blur is only CSS. The six cards now render the same placeholder: company "Client name", views "000M+", subline "00 days / 00 creators", and `public/logos/locked-case.svg` with alt "Locked case study". Real client names, logos, view totals, durations, and creator counts are not passed into those cards. The Trusted By marquee is unchanged and still uses the public logo files. The overlay copy and blur are unchanged.

## topic: pricing-2026-10 — _2026-10-28_

Daniel approved a pricing model that matches the new pitch deck. This supersedes the 2026-10-19 wording that kept creator bonuses on a separate line and stated a flat $50K/month.

- Campaigns start at $50K+/month, all-inclusive: trained creators, scripts, posting, creator bonuses, and weekly reporting. Creator bonuses are no longer described as billed separately.
- We guarantee the client's target CPM. CPM means cost per 1,000 organic views. The public example of a target is sub-$10, or whatever number the client sets. That example is not a new campaign result. The existing anonymized results (under $3 CPM, a consumer app at $0.82, a finance app under $4) stayed, labeled as results rather than the guarantee.
- Videos under 1,000 views do not count toward the client's spend. The older "videos under 1,000 views are free" line was rephrased to that.
- The term is a 90-day minimum, then month to month. No refunds after launch.
- The Service offer in `app/layout.tsx` keeps `minPrice` and `price` at `50000` USD per month, because the floor number did not change. The offer description carries the new wording. Homepage FAQ JSON-LD is still built from `agencyFaqs`. Blog FAQPage JSON-LD is still built from each post's `faqs` array.
- Paid media stays outside the monthly fee. The all-inclusive list Daniel approved does not include ad spend.
- Older entries in this file, `SEO-WORK-DIARY.md`, and the mentorship refund policy were left as history. `content/mentorship-pricing-faq-backup.md` was not touched.

## topic: blog-aeo-2026-10 — _2026-10-29_

Daniel confirmed the text-on-screen essay's "$10K budget" and "~$200K ad spend" lines were old pricing. This supersedes the 2026-10-28 note that left that essay's campaign figures in place.

- `/blog/text-on-screen-ugc` no longer says "20 million views in 30 days" with 3 creators on a $10K budget, and no longer estimates ~$200K of equivalent ad spend. The dashboard figure (`/blog/analytics-dashboard.jpg`, captioned 20.6M views) was removed from the page. The replacement is one anonymized Vo Creations result already approved for the other essays: two apps, 30 days each, 21.5M and 15.9M views. `dateModified` is 2026-10-29. The FAQ array was not changed, so FAQPage JSON-LD stays the same text.
- The agency-comparison essay's opening no longer repeats the direct answer, and the second-half paragraphs that restated the same operating difference were condensed into the "What still lands on your team?" section. Read time on that post is 5 minutes.
- A February 2026 X card on the blog index quoted $10K, $30K, and $40K months and named a client. It was removed. `public/voc-sideshift-deck.html` and `public/voc-sideshift-preview.html` offered a $10K/month package and named clients; they were not linked from the app and were deleted. The homepage package-floor comment no longer lists the retired $10k/$20k/$30k tiers.
- Older decision entries, the pricing index line, and `SEO-WORK-DIARY.md` still record that the floor used to be $30K/month. That is the history of the price change, not a current offer. Daniel's "$200K+ earned" bio line is creator earnings, not a package price. The archived mentorship backup and the refund-policy trial are a different product.

## topic: pricing-2026-10 — _2026-10-29_

Daniel approved marking the Service offer as a starting price. This supersedes the 2026-10-28 note that left both `price` and `minPrice` at `50000`.

- `app/layout.tsx` is the only Offer on the site. Its `priceSpecification` is a `UnitPriceSpecification` with `minPrice` `50000`, `priceCurrency` `USD`, `unitText` `MONTH`, and `referenceQuantity` of 1 `MON`. The flat `price` field is gone. The offer description text is unchanged. Paid-media wording was left as it was.

## topic: drop-client-logo-2026-10 — _2026-10-29_

The logo that this topic removed from the Trusted By strip was put back, first in the strip. The case-study card and its stat were not restored. `case-studies-lock` then replaced all six locked cards with placeholders, so the earlier note that the other cards stayed is no longer the live state.

## topic: site-audit-pass-2 — _2026-10-29_

Daniel approved a second fix pass and a live ship. The hero eyebrow stayed "The in-house UGC agency backed by elite mentorship".

- `/campaigns/maxxd` returns 410 with noindex. The page, its components, and the `/og/maxxd.png` reference are gone. The file itself was not in the repo. Named case studies still stay behind a booking gate.
- `/terms` no longer 308s to the homepage. It 404s. There is still no privacy page and no terms page.
- The homepage H1 is visually "make them remember." The eyebrow sits in a paragraph. An sr-only prefix makes the heading text "Organic UGC for AI and tech apps. Make them remember." The homepage `<title>`, Open Graph title, and Twitter title are "Vo Creations: In-House UGC Agency for AI & Tech Apps".
- Pricing terms are in a three-card program block and again in the FAQ. "Videos under 1,000 views do not count toward your CPM." The guarantee line is "We guarantee your target CPM."
- The proof strip is public and anonymized. Locked cards stay placeholders, with `data-nosnippet` and `aria-hidden` on the fake figures.
- Blog Open Graph cards are `public/og/blog/<slug>.png`. The homepage Open Graph image no longer says "The team behind 1B+ views."
- Organization JSON-LD has `@id` `https://vocreations.com/#organization`, `addressLocality` New York, and `foundingDate` 2025. No street, zip, or phone.
- A LinkedIn company URL check from this environment returned HTTP 999, so the previously confirmed profile was left in schema and `llms.txt` and was not added to the footer. `daniel@vocreations.com` is not already public on the site, so it was not added.
- No hero video was added. The mp4s in `public/videos` are story and creator films, not a labeled short sample for the hero.

## topic: legal-pages-2026-10 — _2026-10-29_

Daniel asked for testimonials, ownership, a weekly-report answer, and public privacy and terms pages. This supersedes the same-day note that `/terms` 404s and that `daniel@vocreations.com` was not on the site.

- Homepage testimonials use three anonymized deck quotes. Person names were removed. No Review or quote schema was added. `llms.txt` says only that client testimonials are anonymized.
- The client owns every video. That line is on the terms card, the FAQ, `llms.txt`, and `/terms`.
- The weekly report FAQ lists views by platform and creator, CPM against the target, top videos and hooks, posted vs. planned, and what is doubled down on next week.
- How it works uses the deck timeline: Day 0 scripts, about 48 hours to brief creators, 10-14 days to first videos, every week double down on the top videos. A monthly video count was still on the pricing card. That claim was removed later. See topic: no-video-count-2026-10.
- Footer, Organization `sameAs`, and `llms.txt` list LinkedIn `https://www.linkedin.com/company/vocreations/`, X, and Instagram. Daniel confirmed the LinkedIn page.
- `/privacy` and `/terms` are indexable, in the sitemap, and linked beside the refund policy. `/terms` has a code comment that counsel still needs to review the page. No hero video was added: the files in `public/videos` are personal creator clips, not a client sizzle.
- Reporting is a daily automated Slack report plus a weekly roll-up. Public copy says "daily Slack reporting," not "weekly reporting."
- Public contact email is the `CONTACT_EMAILS` list in `lib/site.ts`: daniel@vocreations.com and thienvu@vocreations.com. hello@vocreations.com is not used.
- Daniel Yun is Co-Founder in Los Angeles, CA. Thienvu Vo stays Co-Founder in New York, NY. Company HQ stays New York.

## topic: site-audit-2026-10 — _2026-10-29_

Daniel asked for one audit pass on top of the merged pricing. The public mentorship offer is gone. Anonymized campaign results from the pitch deck are now public. Named case studies stay gated.

- `/refund-policy` is the agency policy: no refunds after launch, 90-day minimum, then month to month. It no longer promises a mentorship refund or a $1,000 payment. The mentorship route still returns 410.
- Snapchat is listed with TikTok, Instagram, YouTube, and Facebook wherever the site says where videos post.
- Paid media, the ad spend, is outside the fee and billed on top. That sentence is in the homepage FAQ, the program section, the Service offer description, and `llms.txt`.
- The CPM line is "we guarantee your target CPM." It is not a credit or a refund.
- Locked cards show a readable category and window (`AI app · 3 months` and the five siblings) and a blurred placeholder (`000M+` or `00.0M`). The real deck figures are in the public proof strip and the hero support line, labeled as anonymized Vo Creations results.
- Nine Instagram marquee posts use a saved poster. Two posts no longer return a media file, so those cards use a labeled Instagram fallback instead of a black box.
- Founder titles dropped "CEO/COO of VoC Mentorship." Both bios say co-founder, New York, NY. The footer links X and Instagram. The 404 sets `canonical: null` and `noindex`. Blog `dateModified` is 2026-10-28, and each post has Open Graph and Twitter title, description, and image. Uncited 6.9× and mirror-neuron lines were removed from the text-on-screen essay. Campaign counts in our copy use 50+. The embedded X post that says 30+ was left as the author's words.

## topic: fourth-pass-2026-10 — _2026-10-29_

Daniel approved the footer line, the shorter hero support line, grayscale founders, monochrome client logos, and a live ship of the mobile, blog, photo, and card pass.

- The footer tagline on every page is "The in-house UGC agency backed by elite mentorship."
- The hero support paragraph is one line: "1000+ vetted in-house creators. We guarantee your target CPM." The stats bar is unchanged. Anonymized deck figures stay in the proof strip only. This supersedes the note that those figures also sat in the hero support line.
- Thienvu's photo was cropped from `public/videos/team-thienvu-new.jpg` to a 450px square head-and-shoulders and saved as grayscale. Daniel's file was already a 600px studio headshot and was not recropped. Both render with the `grayscale` class. The backgrounds cannot match: Thienvu's only high-resolution source is an outdoor portrait with a stone column, and the face region is about 450px, so it is softer than Daniel's on a retina screen.
- Trusted By logos stay monochrome (`brightness-0 invert` on that marquee only). Creator posters, thumbnails, and video embeds are not filtered.
- Proof, pricing, testimonial, fit, how-it-works, and team cards use `h-full` so cards in a row share a height and the same padding. How it works stays two columns until the `lg` breakpoint.
- Blog posts dropped repeated fee boilerplate in favor of one link to `/#pricing`, dropped "illustrative" labels, and trimmed a few hype lines in the text-on-screen essay. Headings, proof figures, and original publish dates stayed. `dateModified` is 2026-10-29.
- Mobile controls that were under 44px (nav menu button, booking buttons, blog category chips, table of contents links) were raised. Article body text under 15px in the byline, breadcrumbs, table, and end CTA was raised to 15px. Comparison tables scroll inside the article instead of widening the page.

## topic: no-video-count-2026-10 — _2026-10-29_

Daniel approved dropping the monthly video-count promise and shipping it the same day. No replacement number was added.

- The pricing card no longer says a campaign produces a set number of videos. It still lists trained creators, scripts, posting, creator bonuses, daily Slack reporting, paid media outside the fee, and first posts in 10-14 days.
- The "Where do the videos post?" FAQ, and the FAQPage JSON-LD built from that array, names the platforms and the talking-head format only.
- `public/llms.txt` dropped the monthly volume bullet. The CPM guarantee and the rule that videos under 1,000 views do not count toward CPM stayed.
- `components/HeroStoryCard.tsx` posting stage no longer states a volume. The label is "Posted on the accounts."
- The CPM guarantee and "Videos under 1,000 views do not count toward your CPM" were left as they were.

## topic: homepage-dark-editorial-2026-10 — _2026-10-29_

Daniel said the off-white editorial body was off-brand. The same homepage layout, type, spacing, and copy moved onto a near-black field (`#0B0B0C`, with `#111113` and `#151517` sections). Hairlines are about 10% white. Primary text is `#F2F0EB` and secondary text is 60% white. The hero gradient ends in `#0B0B0C` instead of cream. Trusted By logos are white monochrome. Founder photos stay grayscale. The footer mark is white again. Locked case-study rows are dark cards. No copy changed.

## topic: thienvu-photo-2026-10 — _2026-10-29_

Daniel approved a new portrait of Thienvu Vo and a live ship. The source was a color head-and-shoulders crop, 890×1087. It was saved as `public/videos/team-thienvu.jpg` (progressive JPEG, about 99KB) and `public/videos/team-thienvu.webp` (about 34KB). The homepage team card uses a `picture` element so WebP is preferred and the JPEG is the fallback. Grayscale stays the CSS `grayscale` class, the same treatment as Daniel's photo. The file was left in color.

The team card is 4:5. This crop is already almost that ratio, so `object-position` stays `center` and the full height is visible. A tighter crop off the bottom made his face larger than Daniel's in the same card, so it was not used. Alt text stays his name, matching Daniel's card.

`public/videos/team-thienvu-new.jpg` (the previous 450px grayscale square) was removed. The unused 160px file at `public/videos/team-thienvu.jpg` was replaced by this portrait. `components/HeroStoryCard.tsx` now points at the new JPEG.

## topic: homepage-editorial-2026-10 — _2026-10-29_

The homepage hero became the existing creator reel, full bleed, with the poster as the first paint and the video starting after idle. Reduced motion keeps the poster. Below the hero, the page is an off-white editorial layout. Approved copy, the Slack report, locked case studies, and the footer tagline stayed. The separate framed reel under the logo strip was removed because the reel is now the hero. `.font-display` no longer forces a near-white color, so the paper footer wordmark can be dark. The footer mark on that tone is `brightness-0`. Founder photos are grayscale and load when the section is in view.

## topic: hero-reel-2026-10 — _2026-10-29_

Daniel approved a hero reel from clips already in the repo, and a blurred Slack report image, in one live ship.

- `public/videos/hero-reel.mp4` and `.webm` are 10 cuts, about 3.5 seconds each, 34.7 seconds, from `post-1`, `post-3`, `post-4`, `creator-example`, `creator-success`, and `my-story`. Each vertical clip is centered on a blurred frame so the picture is 16:9. Full color, no audio. MP4 plus WebM stay under 6MB together. Posters are `hero-reel.jpg` and `.webp`.
- The reel is one framed player directly under the Trusted By strip and above "Numbers from recent campaigns." It does not autoplay. The poster is a lazy image. Click mounts the video with `playsInline`, `preload="none"`, and controls.
- `public/proof/slack-report.png` and `.webp` are a generated Slack-style card. The figures are random characters run through a blur. No client names, creator names, or real numbers. The proof section captions it "Every client gets this report in Slack, daily."

## topic: homepage-motion-2026-10 — _2026-10-29_

The closer monogram was absolutely positioned off the right edge of a section with `overflow-hidden`, so the chrome VO was clipped and the headline sat in an empty frame. It now sits in the same `max-w-[1280px]` container as the rest of the page: text and a fully visible mark in two columns from the `lg` breakpoint, stacked and centered under that. The section no longer uses `overflow-hidden`. Scroll rotates the mark about 14 degrees across the section. Copy, type scale, and the mark file are unchanged.

Homepage motion is CSS plus one shared IntersectionObserver in `components/motion.tsx`. An inline script adds `html.js-motion` before paint only when `prefers-reduced-motion` is not set. Without that class, reveals, masks, the photo scale, and the Slack budget wipe stay at their final state, so the page is readable with no JavaScript. Reduced motion also skips count-ups (`useCountUp` and `CountText` leave the SSR string), hero parallax, the monogram rotate, and both marquees. Stats and campaign figures still server-render their final text. Marquee tracks are two equal halves, each with the same trailing gap, so `translateX(-50%)` loops cleanly. The creator row still pauses on hover.

## topic: homepage-hero-clips-2026-10 — _2026-10-29_

Daniel rejected the full-bleed hero reel. A single vertical clip sat inside a blurred 16:9 frame and read as grainy. The hero is now a clean `#0B0B0C` field. The headline stays on the left from the `lg` breakpoint. Four muted 9:16 clips sit to the right, rounded, gapped, and staggered. They drift a few pixels and shift slightly with scroll. On smaller screens the headline comes first, then three of the clips in a row. The fourth clip is desktop-only so the phone row stays readable. Text is not laid over the video. The first poster (`hero-clip-1.jpg`) is the LCP image. The other three videos mount after idle. Reduced motion keeps the posters and does not autoplay. The "Video controls" button is gone. Hero copy and the two links are unchanged.

The clips are short muted trims of files already in the repo: `post-1.mp4`, `post-2.mp4`, `post-4.mp4`, and `creator-success.mp4`, scaled down (540px, or 360px for the smaller source). `hero-reel.mp4`, `hero-reel.webm`, `hero-reel.jpg`, and `hero-reel.webp` were removed.

"Numbers from recent campaigns" is four cells: 130M+, #3 in Finance, 174M+, and $968k ARR, in a 2×2 grid from the `md` breakpoint and stacked below that. The intro line and the Slack report stay. The other homepage rows (453M / 123M / 105M, 19.4M, 21.5M and 15.9M, Under $3 CPM) left this section only. Blog posts, `llms.txt`, and JSON-LD still carry those figures where they were already written. No schema was generated from the homepage row list.

## topic: hero-clip-scale-2026-10 — _2026-10-29_

Daniel asked for the four hero clips to read about 20% larger from 1280px up. The `xl` grid gives the clip column `1.14fr` and the headline `0.86fr`, which widens each clip about 21% without moving the row past the container. Below 1280 the earlier `1.05fr` / `0.95fr` split stays. Stagger, drift, and the phone row are unchanged.

## topic: hero-fourth-clip-2026-10 — _2026-10-29_

Daniel kept the first three hero clips and asked for the fourth to be the remaining unused creator file. Order is `post-1.mp4` (hero-clip-1), `post-2.mp4` (hero-clip-2), `post-4.mp4` (hero-clip-3), then `post-3.mp4` (hero-clip-4). `creator-success.mp4` had been the fourth clip and was replaced. `creator-example.mp4` is 360px wide and was left unused. `my-story.mp4` was not used. The new trim is 5.5 seconds from about 0.45s, scaled to 540×960, muted, same bitrate as the other three. The poster is the opening face frame.

## topic: hero-carousel-2026-10 — _2026-10-29_

Daniel asked for the hero clips to be a small 3D carousel instead of a flat row. `components/HeroCarousel.tsx` places the same four files in a CSS coverflow (`perspective`, `rotateY`, `translateZ`). The front card is full size and plays. The side cards are angled, dimmer, and poster-only. The back card is hidden. It steps every 3.6 seconds, pauses on hover, focus, and a Pause control, and moves with a swipe or the arrow keys. The region is `aria-roledescription="carousel"`. The first poster stays in the server HTML with `fetchpriority="high"`. Reduced motion skips the auto-step and the slide transition and leaves the fanned pose. The phone layout is still headline, then the carousel. This replaces the wider `xl` clip column from `hero-clip-scale-2026-10`.

## topic: closer-balance-2026-10 — _2026-10-30_

Daniel approved a live ship of the closer, performance, grid, and copy pass. Locked lines stayed: the hero eyebrow, the "1000+ vetted in-house creators" subline, the page title, the footer tagline, the visible "make them remember." lockup, and the closer headline "1B+ views. Your target CPM, guaranteed."

- The closer chrome VO had grown to the grid item's min-content width (about 285px) and sat on the right edge, starting above the headline. It now sits in a row with the text, `items-center`, at 228px from the `lg` breakpoint (about 20% smaller) and 144px when stacked. Section padding dropped from `py-24`/`py-32` to `py-14`/`py-16`.
- Our work had its padding inside `max-w-[1280px]`, so the heading landed at x=336 instead of x=280. Team used `max-w-[1100px]` (heading at x=370, rail at x=170). The footer used `max-w-[1200px]` plus `px-8` (rail at x=120). All three now use the same `px-6 md:px-14` and `max-w-[1280px]` shell as the other sections.
- React was emitting `<link rel="preload" as="image">` for the nine below-the-fold `/creators/ig/*.jpg` stills because those `<img>` tags had no `loading="lazy"`. They are `next/image` now, `sizes="280px"`, lazy, so they are not preloaded. Only `/videos/hero-clip-1.jpg` keeps `fetchpriority="high"`. On viewports under 768px the active hero video uses `preload="none"`. Side cards stay posters.
- The hero CTA is "Book a call". `daniel@vocreations.com` and `thienvu@vocreations.com` are mailto links in the footer and the closer. Organization JSON-LD gained an email `contactPoint` for each. No phone or street address was added.
- The H1's accessible name is the sr-only string "Organic UGC for AI and tech apps. Make them remember." The visible lines stay lowercase and are `aria-hidden`, which is what stopped "them" and "remember" from running together.
- The program H2 is "The program: $50K+/mo, all-inclusive." The small kicker next to it is "Pricing" so the phrase is not printed twice. "10-14" became the en dash "10–14" in the live copy and `llms.txt`.
- `llms.txt` dropped the view totals that are not on the homepage (453M, 123M, 105M, 19.4M, 21.5M, 15.9M) and the "50+ campaigns" bullet. The Service `serviceType` is "UGC content" only.
- `/blog` Open Graph title is "UGC insights | Vo Creations". `og:site_name` is "Vo Creations" and `twitter:site` is `@VoCreationsUGC` on the root metadata and on routes that replace `openGraph` or `twitter`.
- The homepage has a `<main id="main">` and the layout has a skip link. The footer X control is 44×44. The bottom row no longer repeats "Vo Creations" beside the copyright. The YouTube card keeps one "YouTube" label. Instagram stills use a sentence for alt text. Headings use `text-wrap: balance`. `public/manifest.webmanifest` is linked from the root metadata. GA loads with `next/script` `strategy="lazyOnload"`. The hero reflection is rounded and sits about 8px above "Pause rotation". The carousel card size was not changed.

## topic: hero-coverflow-2026-10 — _2026-10-30_

The four-clip coverflow read small beside the headline. The desktop card went from 188px to 244px (about 30%) from 1440px, the hero grid gave that column a little more of the 1280 rail, and a second pair of angled cards (±2) opened up so the fan is wider. Phones use a 176px card and only the center plus one card each side, so the row stays inside 390px. From 1024px to 1439px the outer pair is parked again, because that two-column is too narrow for five cards. The headline, eyebrow, subline, and CTAs are not covered. Copy was not changed.

Three clips were added from creator files already in the repo, interleaved with post-1, post-2, post-4, and post-3. `hero-clip-5` is `creator-success.mp4` from 6.7s (the outdoor face, after the phone shot that states a follower count). `hero-clip-6` is `creator-example.mp4` from 4.9s (the creator at the desk). `hero-clip-7` is the same file from 12.0s (the Codédex screen). Each trim is 5.5 seconds, 540×960, muted, about 300KB, with a poster from the opening frame. `my-story.mp4` stayed out. The Our work row is still platform embeds, so those posts were not re-hosted.

Only the front slide mounts a `<video>`. The others are `<img>` posters with `loading="lazy"` and no fetch priority. Under 768px the active file uses `preload="none"`. Elsewhere it uses `preload="metadata"`. `hero-clip-1.jpg` is still the only `fetchpriority="high"` image. Reduced motion still skips autoplay and the slide transition.

## topic: closer-center-2026-10 — _2026-10-30_

The closer row was `justify-start` inside the 1280 rail, so the text block and the chrome VO sat on the left and the empty space was entirely on the right. Measured from the section edges to that group, the gap was 80px on the left and 353px on the right. `lg:justify-center` centers the same group. A remeasure at 1440 put both gaps at 221px. The mark stays `items-center` with the text (midlines within 1px) and the gap stays 64px. Below `lg` the stack is unchanged: the copy is full width of the padded column (24px both sides at 390) and the mark is centered (center at 195px in a 390px viewport). Copy was not changed.

## topic: homepage-c-final-2026-11 — _2026-11-02_

Shipped the approved off-white editorial homepage. The static board was ported into `app/page.tsx`, `components/Nav.tsx` (editorial variant), `components/Footer.tsx`, and `components/WorkCarousel.tsx`. Other routes stay on the dark field and the floating nav.

Locked lines stayed: the eyebrow, the “1000+ vetted in-house creators” subline, the page title, and the footer tagline. Client names stay off the page. Higgsfield and Krea stay in the logo row. No Higgsfield stat or quote. No video-count promise. Founder photos and logos are grayscale. Creator stills stay in color.

The hero coverflow is gone. The only `fetchpriority="high"` image is the chrome monogram (`public/brand/chrome-mono.webp`, a lossless encode of the approved mark). Our work plays the existing Instagram, TikTok, YouTube, and Facebook embeds, and only after a click, so no homepage MP4 is mounted and phones are not preloading one. The supplied `slack-report-blurred.png` is a recreated layout (the board even captions it as a placeholder), so the live image stayed `public/proof/slack-report.png`. Case-study figures stay the blurred placeholders.

Cobalt `#2B3FE8` is only on the filled Let's Talk buttons, the Book a call underlines (`#5A6CFF` on the black closer), the hero stat dots, the carousel progress line, and the open FAQ minus. Scroll motion stayed: headline lines rise and unmask, the monogram rotates within 8 degrees, stats and proof figures count up, the logo row loops in 40 seconds, and sections fade in. Reduced motion and no-JS leave the final text in place. FAQ answers stay in `<details>`. The Good fit / Not a fit cards are not on this layout. Those facts remain in `public/llms.txt`.

## topic: c-hero-blog-fit-2026-11 — _2026-11-02_

Daniel asked for the PR #48 coverflow back inside the approved off-white homepage, for the blog to use that same header and footer, and for the Good fit / Not a fit cards to return.

The hero lockup, eyebrow, subline, title, and CTAs stayed. From 1280px the lockup sits in the left column and `components/HeroCarousel.tsx` sits in the right, inside the 1440 rail. Below 1280 the fan stacks under the lockup. The seven clips and their order are the PR #48 set (`hero-clip-1` through `hero-clip-7`, interleaved). The card stays 244px from 1440px. The outer pair is visible at 1440px and while the hero is stacked (768px to 1279px). From 1280px to 1439px the outer pair stays parked so the two-column fan fits the column. Only the front slide mounts a video: autoplay, muted, loop, playsinline. The other slides are posters with `loading="lazy"`. Under 768px the active file uses `preload="none"`. `hero-clip-1.jpg` is the only `fetchpriority="high"` image. The clips stay in color. Pause, floor, and card shadow use the paper ink instead of the old white-on-black chrome. The chrome monogram left the hero and stayed on the closer.

`/blog` and `components/blog/Article.tsx` render `Nav variant="editorial"` and `Footer tone="editorial"` on the off-white field. Post copy was not rewritten. Cobalt on those pages is the existing Book a call underline.

The homepage `#fit` section restores the earlier bullets and nothing else. Good fit: AI and tech consumer apps, ready for $50K+ a month, organic short-form at scale with a CPM target. Not a fit: budgets under $50K a month, one-off videos, paid-ads-only management. Higgsfield and Krea stayed in the logo row. Founder photos and logos stayed grayscale. No video-count claim was added.

## topic: dark-premium-2026-11 — _2026-11-02_

The off-white editorial page read as a generic magazine template. The homepage and blog went back to the near-black field (`#060606`) with white type, so the existing DarkVeil (desktop, after idle, off for reduced motion) and film grain show through a transparent page shell. Scroll motion is the headline rise, section fades, count-ups, the logo loop, a small hero parallax (copy and the fan, skipped when reduced motion is on), and the closer monogram rotating within 8 degrees.

The structure stayed: 7-clip coverflow, proof, our work, process, gated case studies, Slack reporting, quotes, pricing, Good fit / Not a fit, team, FAQ, journal, closer. From 1280px the fan is a full-width row under the lockup so the outer cards are not cropped by a side column. The desktop card is 268px from 1280px and 300px from 1440px. The faded reflection under the front card was removed. Only the front slide still mounts an MP4.

Section numbers `(01)`–`(11)`, figure indexes, and the “Now playing” labels came off. “remember.” and the other display lines are Inter Tight, not italic Instrument Serif. Cobalt `#5A6CFF` is the Let’s Talk / Book a call fill, the Book a call underline, stat dots, the work progress line, and the open FAQ mark. Locked lines stayed: the eyebrow, the 1000+ subline, the title, the footer tagline, and the closer “1B+ views. Your target CPM, guaranteed.” Higgsfield and Krea stayed. Founder photos and logos stayed grayscale. Videos stayed in color. No video-count promise was added. `/blog` uses that same dark header and footer.

## topic: silk-monogram-2026-11 — _2026-11-02_

The owner pointed at the journal card (the white serif VO on the black “UGC insights.” panel, sitting on the grainy silk) and asked for that mark and that field as the site.

- The primary logo is the existing traced monogram `public/brand/vo-logo.svg` (the same drawing baked into the blog cards). Nav and footer pair it with a tracked “VO CREATIONS” wordmark. The wordmark hides under 480px so the header still fits a phone. A transparent raster, `public/brand/vo-mark.png`, is the Organization logo. Favicon, apple touch icon, and `app/icon.png` were re-exported from that drawing on black. `public/og-image.png` was redrawn on a grainy grey silk with the same mark and the existing “make them remember.” line.
- From 1024px the hero puts a large copy of the monogram in the open space to the right of “make them remember.”, in the row above Let’s Talk / Book a call. It floats 10px on a CSS transform and drifts a little against the headline on scroll. Both motions are off when `prefers-reduced-motion` is set, because `html.js-motion` is not added and `useHeroDrift` returns early. Under 1024px the mark is `display: none` so the lockup keeps the width. The closer mark swapped from `chrome-mono.webp` to the same flat serif SVG.
- The background is one fixed silk for the whole marketing site. `VeilBackground` draws a CSS satin sheet (slow transform, compositor-only) plus the existing film grain. DarkVeil still starts only on desktop after idle, fully desaturated, and the CSS drift stops once that canvas is up so two animations are not running. Phones and reduced motion keep the static sheet. `/privacy`, `/terms`, and `/refund-policy` moved onto the editorial header and footer so they sit on that field instead of the floating pill.
- Cobalt came off. Let’s Talk and Book a call are white pills with black type. Stat dots, the work progress line, Book a call underlines, and the open FAQ mark are white. White on the silk read cleaner than cobalt against a monochrome field.
- Locked lines were not changed: the eyebrow, the 1000+ subline, the title, the footer tagline, and the closer “1B+ views. Your target CPM, guaranteed.” The 7-clip coverflow, Good fit / Not a fit, FAQ, grayscale team photos, and the grayscale Trusted By row (including Higgsfield and Krea) stayed. Videos stayed in color. No new stat was added.

## topic: blog-cover-2026-11 — _2026-11-02_

Blog index cards and the post Open Graph images were the flat black frame: a small serif VO, the title, and the tagline. They were redrawn to the owner's Discord banner.

- The mark is the existing chrome monogram `public/brand/chrome-mono.webp` (the C-mockup "Fig. 01" render), not a new trace of `vo-logo.svg`. A flipped copy of that file sits under it as the floor reflection, masked so it fades out. The field is a black-to-grey silk, the site grain (`public/brand/grain.png`), and a vignette.
- The post title is the bold Inter Tight line. "make them remember." sits under it, and the period is `#8d8d88`. A small "Vo Creations" kicker stays so a shared card still names the brand. Every post uses that frame. The title is not a second headline for assistive tech: the cover is `aria-hidden` and the index card keeps its `h2`.
- The index renders `components/blog/BlogCover.tsx` as HTML, sized with container-query units, so the type stays sharp when the card scales. Open Graph files stay `public/og/blog/<slug>.png` at 1200×630. `scripts/render-blog-og.ts` (`npm run og:blog`) screenshots those same CSS rules. The homepage journal still reads that PNG, so it picks up the new frame without a layout change.
- The serif logo, white-on-black buttons, and the rest of the site were left alone.

## topic: creator-clips-2026-11 — _2026-11-02_

Eight public creator videos were downloaded and re-encoded into `public/videos/creator-01.mp4` through `creator-08.mp4`. Each file is 720×1280 H.264 (High, yuv420p), audio stripped, `+faststart`, and under 4MB. The poster is a jpg from an early face or establishing frame (`creator-0N.jpg`, 540×960).

- The hero coverflow stayed a five-card fan and grew from seven files to nine. It opens on creator-01, then creator-02, then interleaves creator-03, creator-07, creator-06, and creator-04 with the three strongest existing face clips (`hero-clip-1`, `hero-clip-4`, `hero-clip-3`). creator-05 and creator-08 stay in the work row only: one is an overhead table shot, the other is a darker close-up, and both read weaker as a coverflow card. The four existing clips that left the fan were the wide couch shot (`hero-clip-2`), the mid-sentence outdoor trim (`hero-clip-5`), the desk trim (`hero-clip-6`), and the screen trim that shows the Codédex name (`hero-clip-7`). Slides at positions ±3 and beyond stay parked (`opacity: 0`). Only the front slide mounts an MP4. `creator-01.jpg` is the `fetchpriority="high"` image.
- `#work` (`components/WorkCarousel.tsx`) leads with all eight files, then the previous Instagram, TikTok, YouTube, and Facebook embeds. A hosted card mounts its video only while it intersects the viewport (120px of horizontal lookahead). The element is `autoplay`, `muted`, `loop`, and `playsInline`, with `preload="none"` until then. Reduced motion leaves the poster. Embeds are still click-to-load. Captions under the new cards are the platform only.
- No per-clip view count, client name, creator name, stat, or quote was added. Locked lines were not changed: the eyebrow, the 1000+ subline, and the closer “1B+ views. Your target CPM, guaranteed.” Videos stay in color. Founder photos and the Trusted By logos stay grayscale. Higgsfield and Krea stay in the logo row, with no Higgsfield stat.

## topic: creator-clips-2026-11 — _2026-11-02_ (six-clip balance)

Daniel asked for exactly six creators, three men and three women, alternating, with Thienvu left out of every clip. Frames from the eight new files and the seven existing hero trims were compared with `public/videos/team-thienvu.jpg`.

- `hero-clip-5` is Thienvu: same thin round wire glasses, same dark hair with a fringe, same outdoor face as the team portrait. It left both the coverflow and the work row.
- The other men are not him. `hero-clip-1` has curly hair and no glasses. `hero-clip-3` wears a cap and thicker dark round frames, with a mole on the cheek. `creator-05` never shows a face. The visible hair is light brown and the build does not match the team portrait. `hero-clip-6` is a desk profile that also puts the Codédex name on screen, so it stayed out.
- Women in the new set, in view order: creator-01, creator-02, creator-03, creator-04, creator-06, creator-07, creator-08. The row keeps the first three. creator-05 is the only man among the eight new files, so the other two men are the strongest face clips that are not Thienvu (`hero-clip-1`, then `hero-clip-3`).
- Both the hero and `#work` now use that same six, alternating: creator-01 (woman), hero-clip-1 (man), creator-02 (woman), hero-clip-3 (man), creator-03 (woman), creator-05 (man). The older platform embeds stay after those six. The fan still shows five cards. The sixth sits parked at `data-pos="3"`. Locked lines, color video, and grayscale founders and logos were left as they were.

## topic: perf-a11y-2026-11 — _2026-11-03_

Mobile Lighthouse on production was 88, with LCP at 3.0s on `creator-01.jpg` (1.5s of that was load delay) and a 3.3MB `creator-01.mp4` in the trace. Contrast failed on `span.g0` and the reporting "Daily" labels.

- Every `public/videos/creator-*.mp4` and `hero-clip-*.mp4` was re-encoded to H.264 High, yuv420p, about 1.2Mbps, `+faststart`, no audio, and under 1MB. Sources longer than about 6 seconds were trimmed from the start so that bitrate still fit under 1MB. Hero trims were already about 5.5s. Files whose source is narrower than 720 stayed at that width (the 540×960 hero trims and the 360×640 creator-example / creator-success files). `post-*.mp4` and `my-story.mp4` are not in the hero or the work row, so they were left as source files.
- The hero mp4 is not in the DOM until the carousel is in view, the slide is in front, and `creator-01.jpg` has fired load. `preload` is `none` on every video. The poster uses a lowercase `fetchpriority="high"` because React 18's `fetchPriority` prop renders as camelCase, which Chrome ignores. Side posters stay in the HTML.
- `.editorial` `--dim` moved from `rgba(246, 246, 244, 0.42)` (3.8:1 on `#060606`) to `0.56` (about 6:1). The "Daily" labels moved from `text-white/45` (4.46:1) to `text-white/60`. `--mid` already cleared 4.5:1 and stayed.
- Google Analytics was already `next/script` with `strategy="lazyOnload"` for `G-1TESF8060F`. That stayed, so the tag still loads after the page is idle.
- Organization `sameAs` was already the three footer profiles (X, company LinkedIn, Instagram). Those are the Profiles list in `llms.txt`. Daniel Yun's founder Person gained `sameAs: ["https://www.linkedin.com/in/danielyun27"]`, the URL already on that Person. PostalAddress was not edited.
- The anonymized proof row gained a text link, "Request case studies", to the existing booking URL `https://calendar.app.google/8x72A8nxr3gQpVfx7`. Locked case-study copy was not changed.
- The five posts' publish dates were spread across weekdays from 6 Jan 2026 through 2 Nov 2026: text-on-screen 6 Jan (modified 30 Oct, the revision already on the essay), UGC for AI startups 18 Mar, in-house vs marketplace 3 Jun, program cost 18 Aug, hiring questions 2 Nov. `dateModified` matches `datePublished` except on the revised essay. BlogPosting, the visible dates, the index sort, and the homepage journal all read `lib/blog/posts.ts`. There is no RSS feed. Sitemap `lastmod` now comes from those dates and from `lib/content-dates.ts`, which is also what `/privacy`, `/terms`, and `/refund-policy` print as "Last updated".

## topic: hero-declutter-2026-11 — _2026-11-03_

The hero was competing headlines: two display lines (“make them” / “remember.”) at different sizes, plus the accessible “Organic UGC…” string. It is now one Inter Tight headline, both lines the same weight and size, then one secondary off-white subhead: “Organic UGC for AI and tech apps. That’s why we have the biggest.” The eyebrow, the top-right label, the “1000+ vetted in-house creators. We guarantee your target CPM.” subline, the VO monogram, and the stat strip stayed. The H1’s accessible name is “make them remember.” The visible lines stay `aria-hidden` so the two-line split is not read as one jammed word.

The hero’s side-by-side “Let’s Talk” and “Book a call” pair became one white pill, “Book a 30-min fit call”, still pointing at `https://calendar.app.google/8x72A8nxr3gQpVfx7`. The closer’s filled button uses that same label. Its underlined “Book a call” and the nav pill were left as “Book a call”. No video-count promise was added.

The journal feature image was a link whose only child had `alt=""`, so Lighthouse reported “Links do not have a discernible name”. That link now has `aria-label` set to the post title.

Clip overlays use only counts already stored for the source file. There is no Launchpoint export in the repo, and no brand name was stored for any of the six clips.

- `hero-clip-1` is the `post-1.mp4` trim. The original showcase row and `app/blog/text-on-screen-ugc/page.tsx` both record 3.8M for `https://www.instagram.com/p/DTFU5uGjgqV/`. The overlay is “3.8M views”.
- `hero-clip-3` is the `post-4.mp4` trim. The original showcase row recorded 1.5M for `https://www.instagram.com/p/DUMI_NwD0Xa/`. The overlay is “1.5M views”.
- `creator-01`, `creator-02`, `creator-03`, and `creator-05` have no brand and no view count in git history (the creator-clips pass said so explicitly). They render no overlay.

The same `proof` field in `lib/creator-clips.ts` feeds the hero coverflow and the hosted cards in `#work`. This supersedes the “no per-clip stat” line in `creator-clips-2026-11` only for the two files that already had a count.

## topic: field-blue-black-2026-11 — _2026-11-03_

The marketing field moved off neutral black. `body`, the silk sheet, the header scrim, the case-study gate, nav menus, and the Tailwind `bg` tokens that were `#000` through `#060606` are now `#0B0D12`. The silk gradient’s darker stops use that same blue-black, and the lighter folds are the old grays lifted by the same cool bias so the satin still reads. DarkVeil’s black end is floored on `#0B0D12` (`floorCol` in `components/DarkVeil.tsx`) so the desktop canvas does not paint pure black over the sheet. The leaderboard keeps its own purple field.

Body and heading color moved from `#f5f5f3` / `#f6f6f4` / `#fff` to `#EEF0F4`. `--mid` and `--dim` use that same cool white. Filled buttons stayed white pills (`#f4f4f2` or `#fff`) with dark text (`#111110` or `text-black`). Stat dots stayed light.

The hero headline’s letter-spacing went from `-0.05em` to `-0.03em`. Gaps in the hero stack grew: more padding above the eyebrow, and more space between the headline, subhead, subline, button, carousel, and stat row. On a 390×844 viewport the “Book a 30-min fit call” button still finishes inside the first screen.

## topic: named-proof-2026-11 — _2026-11-03_

The owner approved naming clients. The source was the pitch deck extract. Numbers were copied from that extract. Nothing was added that the deck does not state.

- The homepage H1 is visible to sighted users: "Organic UGC for AI and tech apps.", then "make them remember.", then "that's why we have the biggest." in the same Inter Tight lockup. The old sr-only offer was removed so the heading is not read twice. The eyebrow and the subline "1000+ vetted in-house creators. We guarantee your target CPM." stayed. A four-line proof strip sits under that subline: Krea 130M+ views in 3 months, under $3 CPM. Liftoff 174M+ views in 90 days, $0.82 avg CPM. Higgsfield 72M+ views in 35 days, ~$0.96 CPM. FOMO #3 US App Store Finance.
- The anonymized "Numbers from recent campaigns" block and the blurred `#results` table were removed. `#results` is five unblurred cards, in this order: Krea, FOMO, Higgsfield, Liftoff, CookSAT. Each card uses headline metrics only: views, timeframe, CPM, and creators where the deck states them. FOMO also carries its outcome lines (#3 in US App Store Finance, ahead of Cash App and Kalshi, Aug 21, 2026, 3M+ users up from 625K in June, ~50% of users came from creators, sub-$4 CPM). CookSAT carries $968K ARR from organic UGC, zero ad spend, 100K+ users from paid creators posting organic UGC, 55M views, 32 creators tracked, Feb–Sep 2026. Slide commentary that is not one of those fields stayed off the cards (Krea "Still growing", the coaching line, Liftoff "Zero paid ads", the CookSAT view-split lesson). Logos are the existing grayscale files. CookSAT has no logo file in `public/logos/`, so the card uses the name. Under the cards: "Full case studies, spend and playbooks on the call." and the existing booking link. Nav and footer say "Results".
- Testimonials are the five deck quotes, with name and company and no title. The leading ellipsis was dropped. Miguel Lara's second quote is capitalized at "The" so it does not open mid-word. "btw boys" was removed from Will Timberlake's quote. No Review schema was added.
- Organization `foundingDate` is 2026. `llms.txt` says Founded 2026 and lists the named results. Organization and Service descriptions list those results. The closer, the booking URL, the serif mark, and the grayscale founder photos were not changed. No video-count promise was added.
- The terms disclaimer dropped the word "anonymized" and `termsUpdated` moved to 2026-11-03. The "not a promise" sentence stayed. Blog essays were left as written: several of their figures are not named in the deck extract, so they were not assigned to a client.

## topic: cooksat-logo-2026-11 — _2026-11-03_

The CookSAT Results card had used the name because `public/logos/` had no file. The mark was taken from CookSAT's own site: `https://cooksat.com/assets/graphics/branding/CookSAT_vector_logo.svg`, the icon in their nav and the apple-touch icon. Their nav sets the word "CookSAT" beside it in Montserrat Bold (`font-logo`), so the card file is that icon plus those outlines, not a redraw of the panda. `public/logos/cooksat.svg` is that lockup. The card uses the same `grayscale` class as the other result logos, which turns the blue badge gray and leaves the white word white.

## topic: merge-named-proof-2026-11 — _2026-11-03_

`main` and `cursor/hero-declutter-a6f1` both edited the hero. The merge kept both. The named proof strip, the five Results cards, the five deck quotes, `foundingDate` 2026, the CookSAT logo, and the Results nav label stayed. The one-headline lockup stayed too: “make them remember.” is the only display headline, and “Organic UGC for AI and tech apps. That’s why we have the biggest.” stays the secondary subhead. The blue-black field, `#EEF0F4` type, `-0.03em` headline tracking, the single “Book a 30-min fit call” button, and the clip view-count overlays stayed. Below 768px the hero stack tightens so that button still finishes inside a 390×844 viewport with the four proof rows above it. Desktop spacing is unchanged.

## topic: hero-subhead-headings-2026-11 — _2026-11-03_

The hero subhead gained the existing public `1B+` figure. It now reads “Organic UGC for AI and tech apps. That’s why we have the biggest numbers: 1B+ organic views.” The type, weight, and color stayed the subhead’s. `#results` was renamed from “Undeniable impact.” to “Named results.” `#work` was renamed from “Content that converts and goes viral.” to “Creator work.”, which matches the hosted creator clips and the platform embeds that follow them. Under 768px the second hero label, “UGC for AI startups & tech consumer apps”, is `display: none`. The eyebrow stays. The fit-call button still finishes inside a 390×844 viewport. Testimonial bylines gained titles and stay text only, in the same uppercase treatment, with no photos: Miguel Lara, Growth Marketing, Krea (both of his quotes). Will Timberlake, UGC Manager, FOMO. Shotan Jakupov, Head of Growth, Higgsfield. Wassim Bouchelouh, CMO, Liftoff.

## topic: results-quotes-work-2026-11 — _2026-11-03_

Two quotes had named Daniel. They now name Vo Creations, and the attributions were left as they were. Miguel Lara, Growth Marketing, Krea: “Vo Creations helped Krea go from 1→100 with UGC. One of the best agencies in the space.” Wassim Bouchelouh, CMO, Liftoff: “Vo Creations helped scale our UGC efforts from 0 to 100. One of the best teams in this space.” Those sentences were not in `llms.txt` or in the JSON-LD, so those files were not edited for the quote text.

`#results` no longer uses a 3-then-2 span. From 1280px the five cards are `repeat(5, minmax(0, 1fr))` and stretch to one height. Below 1280px they stack in a single column. The CookSAT file’s panda was scaled down and shifted so its word shares the text’s cap height and baseline. The other four logos were already tight wordmarks at `h-6`.

`#work` duplicates its track and advances `scrollLeft` at 32px/s. The loop jumps back by one set width. Hover, focus, pointer, and the arrow nudge pause it, then it resumes. `prefers-reduced-motion` leaves the row still and keeps scroll-snap, arrows, and swipe. An audit of the 23 clips removed three that do not play: Instagram `DYaCAFXvnPw` and `DZ6qfKHRJG6` (oEmbed 404, no poster), and Facebook reel `1604299521120091` (the video plugin says the video is unavailable). The other 20 returned a live oEmbed or a decodable local mp4. The “the same 5 pounds” card is Instagram `DXzgEEwRXm2` and “where do you think” is Instagram `DVzqq6eEVMt`. Both still return oEmbed 200 with a thumbnail, so they stayed. Their play icon is the click-to-load control.

## topic: clip-proof-launchpoint-2026-11 — _2026-11-03_

Launchpoint totals were added as `.clip-proof` labels on the hosted clips that had a verified count. The same `proof` field feeds the hero coverflow and `#work`. creator-01 is “4.6M views”, creator-02 is “4M views”, and creator-05 is “2.4M views”. hero-clip-1 stayed “3.8M views” and hero-clip-3 stayed “1.5M views”. creator-03 (“Sidehustle for beginners”) is “3M views”, also from Launchpoint. None of the platform embeds in `#work` had a verified view count, including “the same 5 pounds” (`DXzgEEwRXm2`) and “where do you think” (`DVzqq6eEVMt`), so those cards stay unlabeled.

## topic: results-card-rows-2026-11 — _2026-11-03_

The five result cards stayed one equal-width, equal-height row from 1280px. Krea gained “Jul 28 – Oct 18, 2026”, “4.7M engagements, 4.7% rate”, and “1.8M likes”. Higgsfield gained “Jun 29 – Aug 3, 2026”, “502K likes”, “336K shares”, and “228K comments”. Liftoff gained “May 1 – Jul 31, 2026”, “8.5K posts”, “11.4M engagements”, “Zero paid ads”, and “4.8★ App Store, 101K ratings”. FOMO’s rank line became “in US App Store Top Free Finance”, and “Sub-$4 our CPM” was corrected to “Sub-$4 CPM”. CookSAT gained only “63% of views from one creator”. The hero proof line and the matching FOMO phrase in `llms.txt` and Organization/Service copy use “Top Free Finance” too, so the page does not state two different ranks.

## topic: kelly-work-clip-2026-11 — _2026-11-03_

Kelly Zhao’s Higgsfield clip was added to `#work` only, as the first card. The hero stayed the existing six, three women and three men. The source file was the Launchpoint CDN mp4 (`instagram-imported/17882111553655211-…`). It was 14.2s, so the hosted file is the first 6 seconds: H.264 High, yuv420p, 720×1280, 30fps, no audio, `+faststart`, 711KB. The poster is `public/videos/creator-kelly.jpg`, 540×960, from 0.4s. The overlay is “2.2M views”. Simran Batra was not added. No other EJ Mae Palafox clip was added.

## topic: work-view-labels-2026-11 — _2026-11-04_

Every `#work` card that had no view overlay gained one, in the same `.clip-proof` pill as the hosted clips. Two embeds already had an exact count in the repo: `DTRCvh2E1Lu` is the old `post-2.mp4` row and the text-on-screen essay, both “3.7M”, so the label is “3.7M views”. `DUMI_NwD0Xa` is the old `post-4.mp4` row, “1.5M”, the same count already on `hero-clip-3`, so the label is “1.5M views”. The other twelve embeds had no recorded count. The owner confirmed each is over 1M views, so those labels are “1M+ views”. The earlier hosted labels (2.2M, 4.6M, 3.8M, 4M, 1.5M, 3M, 2.4M) were left as they were. `hero-clip-1` and `hero-clip-3` had been captioned “Creator”. Their source posts are Instagram (`DTFU5uGjgqV` and `DUMI_NwD0Xa`), so those two captions now say Instagram. The hero coverflow was not changed.

The twelve “1M+ views” placeholders were then replaced with supplied counts, still in the same pill: `DXzgEEwRXm2` 2.1M, `DVzqq6eEVMt` 1.1M, YouTube `urpg-ygRKto` 591K, TikTok `@abgetsfit_` 386K, `DY5IDHqknw4` 16.8M, TikTok `@codewithsam4` 1.2M, YouTube `k1NNFSkVAgs` 549K, `DXSp7ttDH9D` 1.1M, TikTok `@jacobw.health` 6.3M, `DXE2rDtE2lI` 845K, `DWtNDXqjl3I` 730K, `DaJ2O4ON_uK` 357K. `DTRCvh2E1Lu` stayed 3.7M and `DUMI_NwD0Xa` stayed 1.5M. The hosted labels were not edited.

## topic: hero-offer-mark-2026-11 — _2026-11-04_

“Organic UGC for AI and tech apps.” was raised to the same Inter Tight weight, tracking, and size as “make them remember.” The words were not changed. “That’s why we have the biggest numbers: 1B+ organic views.” stayed the quieter line under it. The field stayed `#0B0D12` and the type stayed `#EEF0F4`.

The design lead then stepped the offer back down. “make them remember.” stayed the only large headline, about 89px at 1440. The offer is Inter Tight weight 500, `#E6E8EC`, about 54px at 1440 (`clamp(48px, 3.75vw, 58px)` from 1280px) and 32px below 768px, with 32–40px of space above it (about 33px on a phone, 36px from 1280px). “That’s why we have the biggest numbers: 1B+ organic views.” is 20px in `#C9CDD4`. The words were not moved.

The desktop hero monogram was scaled to about 60% of its previous widths: 79px from 1024px, 108px from 1280px, and 118px from 1440px. It is painted `#B8BCC4` through a mask of `vo-logo.svg`, so it reads as matte silver instead of a solid white block. Nav, footer, and the closer mark were left white.

“5M+ users converted” became “5M+ installs and signups” on the hero stat, in Daniel Yun’s bio, and in `llms.txt`. `#pricing` had repeated the hero’s offer. It is now “What $50K+/month buys”, which matches the `$50K+` price already in that section.

## topic: testimonials-four-2026-11 — _2026-11-04_

Miguel Lara had two quotes. The shorter one, “The UGC agency we trust most in the space.”, was the featured line. It was removed. His longer quote stayed: “Vo Creations helped Krea go from 1→100 with UGC. One of the best agencies in the space.” Will Timberlake, Shotan Jakupov, and Wassim Bouchelouh were left as they were. The featured line and its byline went with that quote, so the section is four equal cards, two columns from 768px.

## topic: case-study-wall-2026-11 — _2026-11-10_

A public `/case-studies` index was added in the PlayKit pattern of one card, one number, and one outcome line, using only figures already on the four named pages. Each case study gained a stat strip above the existing story. Higgsfield is the only client with a Creator work clip on file (Kelly Zhao, 2.2M views). The other three render no clip grid. Krea’s window is stated as 12 weeks, matching Jul 28–Oct 18. The homepage Results cards stayed anonymized. The blog closer links to the index instead of saying the studies stay behind a call. The homepage h1 no longer repeats “make them remember.” in a second hidden node. The meta description no longer names Liftoff. Privacy names Calendly. The UGC-for-AI post kept its March 18, 2026 publish date and gained a November 3, 2026 updated date, the day those campaign figures were added. The silk field is absolute and inset 0 on the page, so a tall section does not fall off the texture onto flat `#0B0D12`. The bordered Summary tables and the Client, Window, and What we did lines were removed. Unique table rows moved into the stat strip, which is four columns from 1024px so each study ends 4+3. Index cards are one link each, with a full-width hairline and a “Read case study” line. The hairline is the light `--hair` rule. A `#23272f` line matched the dark silk and disappeared above the left card. The index “Read case study” line is solid `#8A8F98` at weight 500, with no opacity or blend of its own. Higgsfield’s total views read `72M+`, with `Dashboard: 72.5M` on a 12px line under it. Logo boxes are sized so the wordmark cap, and FOMO’s lowercase body, sit near 18px.

## topic: design-review-2026-11 — _2026-11-04_

The homepage team grid dropped the staggered column offsets. There was no `.team-photo` class and no `nth-child` offset. Founder photos stayed in the two-column cards. Case-study tables were made four rows each: Higgsfield’s likes, comments, and shares were merged into the engagements row, and Krea’s likes were merged into the engagements row. No new number was added. Liftoff stayed at four rows because the older engagement totals were deliberately left off that page. Section headings on the four case studies are Summary, What we did, Why it worked, Quote, and CTA. The silk field was already a `position: fixed` layer. No `background-attachment: fixed` was in the CSS, and the nav does not change style on scroll. On desktop the hero monogram is `#C4C8CF` and flush right. Its height is 1.614em of the headline, so the top meets the cap of “make them” and the bottom meets the baseline of “remember.” The silk field is `position: fixed` at `100vh` so it is not sized to the page. The headline lockup itself was put back to main: “make them remember.”, “Organic UGC for AI and tech apps.”, and “That’s why we have the biggest numbers: 1B+ organic views.”, with the previous stat row. The mark’s size and `#B8BCC4` color were left alone. Below 1024px the mark stays hidden.

## topic: build-pack-2026-11 — _2026-11-04_

The November 3 build pack replaced the pricing and comparison essays and kept the 12-questions slug. `/blog/what-a-managed-ugc-program-costs` 301s to `/blog/ugc-agency-pricing`. `/blog/in-house-ugc-vs-marketplace-vs-freelancers` 301s to `/blog/ugc-agency-vs-in-house`. New posts `/blog/ugc-vs-paid-ads-app-growth` and `/blog/in-house-creator-programs-stall` are dated 2026-11-03 and use the existing chrome-VO cover. Named pages `/case-studies/fomo`, `/liftoff`, `/higgsfield`, and `/krea` are Article pages with Daniel Yun as author and that same date. There is no CookSAT case study.

Every `[NEED]` claim was dropped instead of published. That includes the CPM-miss remedy, the CookSAT power-law sentences on the new posts, the FOMO views/creators row, the Krea creator count, and the alternate Krea quote. Quotes on the new pages use the current “Vo Creations” wording. The fit call stays 30 minutes. Homepage `#results` cards stay anonymized, including the off-deck rows already on those cards. Clip proof labels and the Makon logo stayed. Chad Parian and Adam Chen are listed without photos, because none are in the repo. The hero H1 is now “Your in-house UGC team, without hiring one.” The stat strip no longer says “5M+ installs and signups”; that figure is “5M+ users” on Daniel’s bio.

## topic: anonymized-results-2026-11 — _2026-11-04_

Client names and logos came off the `#results` cards and the hero proof strip. The labels are “AI creative platform”, “AI video generation app”, “Consumer finance app”, “Test prep app”, and “Fitness social app”. The finance card’s “#3” figure and “in US App Store Top Free Finance” line were removed, and so was “Ahead of Cash App and Kalshi”. The figure is now the existing “3M+”, with “users, up from 625K in June” still under it. The hero strip line is “3M+ users, Sub-$4 CPM”. The other figures stayed. The same categories and the dropped rank are in the Organization and Service descriptions, `llms.txt`, and the anonymized campaign lines in the cost and AI-startups essays. The section heading is “Results.” The Trusted By marquee already included Krea, Higgsfield, Liftoff, and FOMO. CookSAT was the one Results logo missing from it, so `public/logos/cooksat.svg` was added to that row. The strip’s invert filter turned its panda into a white disc, so the file is painted as a `#B4B8BF` mask at the same 0.8 opacity as the other marks, and the box height is tuned so the word’s cap height matches them. Each Results card’s category sits above the figure as a 12px uppercase label, `#7C828C`, tracking `0.08em`. The named testimonials were not changed. A search of the repo found no post URL attached to these campaign figures, so no “View live source” link and no “Posts tracked at post level” note were added.

## topic: silk-drift-2026-11 — _2026-11-04_

The grainy silk gradient now keeps drifting. `.silk-sheet` runs `silkDrift` for 36s, ease-in-out, infinite, alternate. The travel is `translate3d(-2vw, -1.2vw, 0)` and `scale(1.008)`, about 2% of the hero width and under 3%. The turnaround is the alternate reverse, so there is no seam. Only `transform` is animated, with `will-change: transform`. The gradient colors were not changed. `public/brand/grain.png` stays a still overlay. `prefers-reduced-motion: reduce` sets the sheet’s animation to none. The desktop WebGL canvas used to cover the sheet after idle and stop this drift, so `VeilBackground` no longer mounts it.

The drift was then made easier to see. The loop is 24s, still ease-in-out and alternate. The travel is `translate3d(-5vw, -3vw, 0) scale(1.03)`. The sheet was enlarged to `left: -22%`, `top: -24%`, `width: 154%`, `height: 160%`, which still covers the viewport at both ends of the loop on a phone and on a wide desktop. Only `transform` moves. The grain stays still.

## topic: silk-v3-2026-11 — _2026-11-04_

The field became two layers. The sheet is `inset: -15%` and runs `silkA` for 14s, ease-in-out, infinite, alternate, from `translate3d(-6vw, -4vw, 0) scale(1.08) rotate(-2deg)` to `translate3d(6vw, 3vw, 0) scale(1.14) rotate(2deg)`. A sheen div sits above the sheet and under the grain: `radial-gradient(ellipse 45% 35% at 50% 50%, rgba(200, 206, 216, 0.16), transparent 70%)`, `mix-blend-mode: screen`, `pointer-events: none`, `inset: -40%`. It runs `sheen` for 9s, ease-in-out, infinite, alternate, from `translate3d(-18vw, 8vw, 0)` to `translate3d(18vw, -6vw, 0)`. Both set `will-change: transform` and animate only `transform`. The grain stays a still overlay. `prefers-reduced-motion: reduce` sets both animations to none.

## topic: closer-chrome-2026-11 — _2026-11-04_

The large white serif VO in the closer (“Ready to scale?”) was replaced with the blog-cover chrome mark. The source is the existing `public/brand/chrome-mono.webp`. The closer files are a 640×764 encode with alpha: `public/brand/closer-chrome.webp` (46KB) and `public/brand/closer-chrome.avif` (22KB). The hero monogram stayed the matte silver mask of `vo-logo.svg`. The closer box stayed in the same corner, then was scaled to about 88% of that size: 84px, and 220px from 1280px. From 1280px its vertical center lines up with the closing headline. The chrome image uses `brightness(0.88)` and `contrast(0.95)`. A short flipped copy of the mark sits under it, masked so it fades out. The image alt is “Vo Creations”. The reflection is `aria-hidden`. The closing headline tracking matches the hero, `-0.03em`. The closer’s underlined “Book a call” link was removed. The filled “Book a 30-min fit call” button and the nav “Book a call” button stayed.

## topic: homepage-intro-2026-11 — _2026-11-10_

The homepage gained a first-load intro in the spirit of a short logo veil, using the existing traced monogram (`public/brand/vo-logo.svg`) instead of a new stroke path. That file is a filled potrace outline, so the mark fades instead of drawing a stroke. The field is `#0B0D12`. The mark is a vertical gradient from `#C4C8CF` to `#B8BCC4`, masked with the same SVG the hero already uses. No second asset and no accent color. The first timing faded the overlay while the mark was still up, so the centered VO crossed “tech apps” and sat on top of the hero monogram. The mark now fades in over 350ms with `cubic-bezier(0.22, 1, 0.36, 1)` and a scale from 0.98 to 1, holds through 450ms, and fades out by 600ms with ease-in. The overlay stays at opacity 1 until 550ms and fades out by 800ms with ease-in-out. The mark is at opacity 0 before the overlay drops under about 0.85. The safety timeout is 900ms so it does not cut that fade.

The overlay is a server-rendered, `aria-hidden`, `pointer-events: none` layer on `body` (`components/IntroOverlay.tsx`). It does not wrap the hero, so the headline stays in the HTML and clicks reach the page during the veil. A blocking script in `app/layout.tsx` runs before paint. It returns unless the path is `/`, `prefers-reduced-motion` is not `reduce`, and `sessionStorage` key `vo-intro` is empty. It writes that key before setting `data-intro="play"`, so a second load in the same tab never paints the overlay. CSS defaults the overlay to `display: none` unless that attribute is `play`, including an inline rule in `head`, so a return visit does not flash. Click, key, wheel, touch-move, or a scroll with `scrollY > 0` sets `data-intro="done"` immediately. The same script listens for `animationend` on `#intro-overlay` and has a 900ms timeout so a stalled animation cannot leave the veil up. A `MutationObserver` puts the attribute back if hydration clears it, seeking the animation with `--intro-seek` so it does not restart from zero. Reduced motion is also a `display: none` rule, so the veil stays off even if the attribute is set.

## topic: fomo-creators-own-accounts-2026-11 — _2026-11-11_

Daniel confirmed that about 50% of FOMO’s users came from creators, and that all of them were Vo’s creators. The FOMO study had said Vo trained and coached creators inside FOMO’s own program. That paragraph was removed. The remaining line keeps the same window, user counts, and CPM, and names Vo’s creators. The stat strip was already “~50%, all of them Vo creators”, so it stayed. The same phrase was aligned on the anonymized finance card, in `llms.txt`, and in the two essays that cite the figure. No new number or quote was added.

Daniel also confirmed that creators own their accounts. How it works, the video-ownership FAQ, and the ownership block already said that in one line. The open note above How it works, which was waiting on “dedicated accounts” wording, was removed. `llms.txt` gained the same sentence next to the existing line that the client owns the videos.

## topic: krea-clip-board-2026-11 — _2026-11-12_

Eight Krea clips from Daniel’s Launchpoint Creative page were added to `/case-studies/krea` only. They sit after the stat strip and before “What we did”, as part of the story. Higgsfield’s Kelly Zhao clip stayed after that study’s story, so the shared case-study template did not move it. The homepage, the other studies, the Miguel Lara quote, and the Krea stat strip were not changed. Simran Batra was not added.

Each card is the creator’s name and the rounded Launchpoint view count. Handles and post URLs were not on file, so none were written. Video titles are not on the page. Order is most views first: Cat Vancity 4.8M, Sarah Stiles 4.0M, William Pham 1.4M, Enya Cheng 1.2M, Leon Song 1.2M, EJ Mae Palafox 1.1M, Zion Raines 1.0M, Claudia Wong 1.0M. Launchpoint spelled the last name “Claudia wong”. The page uses “Claudia Wong”. The 4.0M and 1.0M labels keep the decimal Launchpoint showed.

The files follow the hosted-clip pattern: first 6 seconds, H.264 High, yuv420p, 30fps, no audio, `+faststart`, poster 540×960. Nothing was upscaled. Cat Vancity and Claudia Wong stayed 576×1024 because that was the source. The other six stayed 720×1280. Zion Raines’s source opens on a different speaker for about 4.6 seconds, so his 6-second window starts at 4.8s and the poster is the face frame at 5.6s. The other posters are face frames inside the opening trim: Cat and Claudia at 0.4s, the rest at 1.2s. Cat, Claudia, Leon, William, and Zion used CRF 26 with a 1300kbps cap. Sarah, Enya, and EJ used CRF 28 with a 1050kbps cap so those files stayed under 1MB. Encoded sizes: cat 400366, sarah 825245, william 714398, enya 883096, leon 771435, ej 824735, zion 478472, claudia 557688 bytes. Videos stay in color. Cards use the existing `.clip-proof` pill. The poster stays up until a click, then the mp4 mounts with `preload="none"`, so the eight files are not fetched with the page and the native control bar does not cover the view count. Posters are lazy. From 768px the board is four columns and at most 1080px wide, centered on the text column. Below that it is two columns inside the column. The stat strip stays in the 720px measure.

## topic: installs-signups-10m-2026-11 — _2026-11-12_

Daniel Yun set the homepage hero stat from 5M+ to 10M+. The label stays “installs and signups”, and the end dot on the number stays. `heroStats` now counts to 10 with the same `${n}M+` format, so the server HTML reads “10M+”. `public/llms.txt` uses the same fact. Meta descriptions, Open Graph, and JSON-LD did not state this figure. Daniel’s bio stays “His app campaigns: 500M+ views, 5M+ users.”

## topic: homepage-intro-2026-11 — _2026-11-12_

Daniel Yun said the first-load veil was too fast. The mark still fades in with `cubic-bezier(0.22, 1, 0.36, 1)` and a scale from 0.98 to 1, now over 0-500ms. It holds from 500ms to 1100ms, then fades out from 1100ms to 1400ms with the same ease-in as before. The overlay stays at opacity 1 through 1500ms, which is 100ms of solid `#0B0D12` after the mark is fully gone, then fades out by 1900ms with the same ease-in-out. That gap is the whole point of the retiming: the mark cannot still be on screen when the overlay starts to lift. The safety timeout moved from 900ms to 2400ms. The head script starts the clock before the overlay node is parsed, so a timeout only 100ms past 1900 was landing a few milliseconds before the last frame of the fade. 2400ms lets `animationend` clear the veil after the 1900ms fade, and still removes it if the animation never finishes. The hydration seek cutoff moved from 800ms to 1900ms. Reduced motion, dismiss on click, key, wheel, touch-move, or scroll, and the `sessionStorage` key `vo-intro` were not changed. Mark color, size, and position were not changed.

## topic: trusted-by-logos-2026-11 — _2026-11-12_

Nine client marks joined the homepage Trusted By marquee, after the existing eleven. The files already in `public/logos/` stayed byte-identical, including CookSAT, Aonic, Notta, Softr, Fable, BlackBox AI, Krea, Higgsfield, Liftoff, fomo, and Makon AI. Methods was left off, even though it sits on the pitch-deck “ALSO WORKED WITH” row. `LogoImage` was not changed. Each new file is a tight-cropped PNG, 96px tall, `#111111` on a transparent background, in the same `h-[18px] w-auto xl:h-[21px]` box. The marquee’s existing `brightness-0 invert opacity-80` filter paints them matte silver with the older marks.

Display names in `trustedBrands`, which also supply the alt text, are micro1, Decart, Tab, Hedra, Cantina, Teamily, Based Body Works, Santa Cruz Paleo, and OpenArt AI.

- **micro1.** Official wordmark SVG of the “micro1.” paths, including the period, rendered at full opacity. The companion official SVG is the same geometry in white at 50% opacity, which would have sat fainter than the rest of the row.
- **Decart.** Official nav SVG. The icon fill `#2548F6` and the `currentColor` word were both rendered as `#111111`.
- **Tab.** Official icon `https://tab.bot/homepage/tab-icon-512.png`. The two eyes were kept as transparent holes so the invert filter does not fill the squircle solid. The word “tab” is the deck-prepared grayscale wordmark. A fetch of `https://tab.bot/logo.svg` returned a 404 HTML page, so that file was not used. Icon height matches the word, and the gap follows tab.bot’s nav (10px on a 30px word).
- **Hedra.** Official “HEDRA” wordmark SVG, white fills rendered as `#111111`. The symbol lockup was not used.
- **Cantina.** Official wordmark SVG. The teal gradient was flattened to `#111111`.
- **Teamily.** Official lockup `https://teamily.ai/icons/teamily-with-text.png`, which reads “Teamily AI”. The green tile was dropped and the T mark kept as dark ink, with the two eyes as holes, so the invert filter keeps the character. The deck-prepared PNG had filled that icon into a blank bar.
- **Based Body Works.** Official BASED wordmark from `https://based.com/cdn/shop/t/174/assets/bbw-wordmark-light.svg`, paths filled `#111111`. The dark variant’s inner-shadow filter was not applied, because it extends the canvas past the letters. Alt text is “Based Body Works logo”.
- **Santa Cruz Paleo.** Official nav logo `https://santacruzpaleo.com/cdn/shop/t/12/assets/shto-scp-mnav-v2-logo-600.png`, trimmed to the ink and scaled to 96px. The rules above and below the words stayed.
- **OpenArt AI.** Official vector `https://cdn.openart.ai/assets/home/openart_logo_20240529.svg`, white fills rendered as `#111111`. The supplied pageforge raster is the same mark with 38px of content, which would have been soft beside the 96px files.

## topic: fomo-brand-case-2026-11 — _2026-11-12_

Daniel Yun set the written client brand to lowercase fomo. User-facing copy, including sentence starts, titles, meta descriptions, Open Graph, JSON-LD, breadcrumbs, alt text, and `llms.txt`, uses that casing. The slug `/case-studies/fomo`, the logo file, and code identifiers stayed. Claims, dates, quotes, the ~50% creator line, and “Creators own their accounts” were not rewritten. Homepage result cards stayed “Consumer finance app”.

Homepage testimonial bylines were already `text-transform: uppercase`. That treatment would have painted the brand in caps, so the brand word is wrapped in `.keep-case` inside the byline. The class sets `display: inline`, clears the byline span’s margin and padding, and sets `text-transform: none`, so the word stays lowercase on the same line. The rest of each byline stays uppercase.

## topic: trusted-by-strip-2026-11 — _2026-11-12_

Daniel Yun said the Trusted By strip was laggy and that the CookSAT logo needed a check. The live mark was a solid disc beside the word.

The disc was the alpha mask in `.trusted-cooksat`. `public/logos/cooksat.svg` is an opaque blue badge plus an opaque word, so `mask-mode: alpha` keeps the whole badge and drops the panda. `brightness-0 invert` does the same thing, which is why the mask existed. A luminance read of that same SVG keeps the chef hat, the face, and the word. The strip now uses `public/logos/cooksat.png`, a tight 96px-tall bake of that file. Rec.709 luma (gamma-encoded, the same weights a luminance mask uses) is the alpha of white. Nothing was redrawn. The official word is still CookSAT. The SVG stays in `public/logos/` as the source. At the row’s 80% opacity, the word and the white parts of the panda land on the same silver as the other marks, about `#CECFD0` on `#0B0D12`. The blue circle stays a mid alpha, so the hat and face stay lighter than the badge and the black features stay holes. A flat `#111` plus invert would have flattened the hat into the circle.

The other 19 marks were already correct as silhouettes. Their alpha channels were left as they were. RGB was set to white, which is what `brightness-0 invert` already produced on screen, so the row can paint them with `opacity-80` only. A composite of the old filter and of the baked files on `#0B0D12` matched on every pixel. Case-study logos still run `.work-logo`’s invert. On white ink that filter is a no-op and the silver is unchanged. Methods stayed off the strip. The fomo.family name was not retouched.

The lag was the 20-mark row (40 images, counting the duplicate) moving inside a masked parent while each image ran a live invert. The invert is gone, so the masked parent is compositing a plain translated layer instead of forty filtered images. An overlay fade was tried and dropped: the strip sits on the moving silk, and a flat `#0B0D12` ramp covered that silk and left the ends darker than the gaps between marks. The 6% fade stays the existing mask, `linear-gradient(90deg, transparent, #000 6%, #000 94%, transparent)`, on the overflow wrapper. The loop is `scrollLogos`, `translate3d(-50%, 0, 0)`, linear, infinite, with `will-change: transform` only when motion is allowed. The old loop was 40s for 11 marks. The 20-mark row is 1.8165 times as wide at 18px height and a 44px gap, and 1.8167 times as wide at 21px and a 72px gap, so one duration covers both: 72.7s. `motion-reduce:animate-none` and the reduced-motion rule in `globals.css` still set the animation to none. The silk sheet and sheen were not changed.

## topic: fomo-clip-board-2026-11 — _2026-11-12_

Four color clips were added to `/case-studies/fomo` only. They sit after the stat strip and before the story, the same `leadClips` board Krea already uses. Higgsfield’s Kelly Zhao clip stayed after that study’s story. The homepage, including the creator-05 “2.4M views” label, the other studies, the Will Timberlake quote, the fomo stat strip, and the locked story copy were not changed. Methods stayed off the Trusted By strip. Simran Batra was not added.

Each card is the creator’s name and the view count. No handles, last names beyond the ones already on file, or post URLs were written, and no Instagram URL is on the page. Order is most views first: Timmy Pham 2.4M, Bella 93.4K, Kat 25.5K, Lukas 20.5K. Timmy Pham’s 2.4M is the rounded Launchpoint count already on the homepage for this same clip (creator-05), not an Instagram count. Bella is the Instagram display name. Kat and Lukas had no display name on the profile, so the page uses the first name from the handle and does not invent a last name. 93.4K, 25.5K, and 20.5K are the rounded Instagram Reels grid counts from November 12, 2026.

The files follow the hosted-clip pattern: 6 seconds, H.264 High, yuv420p, 30fps, no audio, `+faststart`, CRF 26 with a 1300kbps cap and a 2600k buffer, poster 540×960. Nothing was upscaled. All four sources were already 720×1280, and all four encodes stayed under 1MB, so none needed the CRF 28 pass. Videos stay in color. Encoded sizes: timmy 891325, bella 872354, kat 591840, lukas 772447 bytes. Posters: timmy 63330, bella 60498, kat 59633, lukas 52001 bytes.

In-points, from the start of each source: Timmy Pham 24.2s (poster 24.4s), Bella 31.4s (poster 32.0s), Kat 19.4s (poster 20.0s), Lukas 19.5s (poster 23.0s). Timmy’s window opens on “Take first copytrade” with the trading app on the phone. That shot ends before 28.2s, so the last part of the file is the following “Grab Lunch” beat. The homepage creator-05 file is still the opening of the same source and was not replaced. Bella’s window holds “Take first copy trade” and the phone, then the “We already up” beat. Kat’s window opens on the wide fomo.family portfolio, address bar readable, and stays on that app. Lukas’s window holds the on-screen title “2. FOMO” and the trading UI for the full 6 seconds. The later cut away from that app is not in the file.

## topic: liftoff-clip-board-2026-11 — _2026-11-13_

One color clip was added to `/case-studies/liftoff` only. It sits after the stat strip and before the story, the same `leadClips` board Krea and fomo already use. The board is one clip because only Henry had a verified product-visible Liftoff reel among the requested accounts. Higgsfield’s Kelly Zhao clip stayed after that study’s story. The homepage, the other studies, `llms.txt`, the Wassim Bouchelouh quote, the Liftoff stat strip (174M+ views in 90 days at $0.82 CPM), and the locked story copy were not changed.

The card is the creator’s name and the view count: Henry, 56K views. 56K is the Instagram Reels-grid count as displayed, not a Launchpoint aggregate. The handle, a last name, and any post URL were not written, and no Instagram URL is on the page.

The file was used as supplied. It was not re-trimmed or re-encoded. It is the last 6 seconds of Henry’s reel (source in-point 3.6s): 6.000s, H.264 High, yuv420p, bt709, 30fps, 720×1280, no audio, `+faststart` (`moov` before `mdat`), 872,762 bytes. The gold Liftoff rank emblem is in the window, visible in the last ~2.6 seconds. The poster is the supplied emblem-visible frame, kept at 720×1280 and 83,282 bytes, loaded lazy. The mp4 in `public/videos/liftoff-henry.mp4` mounts on play with `preload="none"`. Video stays in color.

From 768px the one tile is a single cell of the four-up board (`(min(1080px, 100vw - 96px) - 84px) / 4`, where 84px is three 28px gaps), aligned to the article column so it sits under the heading. Below 768px it is the first cell of the two-column board. The stat strip stays in the 720px measure.

## topic: internal-dashboard-2026-11 — _2026-11-13_

ManyChat reimbursements came off every client-provides line. The homepage “You give us” column and the “What do I need to provide?” FAQ now read: “An onboarding survey, free product, promo codes or app access, and custom tracking URLs.” The second sentence of that FAQ stayed: “We handle scripts, briefing, coaching, posting, editing, creator bonuses, and the daily report.” The pricing essay’s give-us sentence dropped the same clause and was left grammatical: “What you give us: an onboarding survey, free product, promo codes, or app/site access, and custom tracking URLs.” That essay did not gain the dashboard copy.

The homepage gained two blocks after the daily Slack report, in the same display heading and lede as that section. The first is headed “An internal dashboard.” Campaigns run from an unnamed internal dashboard that tracks every creator, video, account, and view, and the rest of the metrics. Creator payouts, Tier 1 country targeting, turning organic posts into paid, and running paid ads are described as happening there. The second is headed “Creator tools.” Creators get auto-DMs, an auto-poster, Doomscroller, an AI editor, and trial reels. The reporting FAQ keeps the Slack daily report and adds one sentence: campaigns also run from that dashboard. `public/llms.txt` carries the same facts in one bullet.

The dashboard is never given a product or vendor name, in site copy, `llms.txt`, docs, comments, or alt text. Slack daily reports stayed. Paid ad spend stayed billed separately. Locked hero, pricing, CPM guarantee, case-study, and testimonial copy was not changed.

## topic: liftoff-higgsfield-clips-2026-11 — _2026-11-13_

The Liftoff and Higgsfield proof boards each gained a second clip. Locked story copy, quotes, and stat strips were not changed. The homepage, the other studies, and `llms.txt` were not changed. No handles, last names beyond the ones already on file, platform captions, or post URLs were written.

`/case-studies/liftoff` stays a `leadClips` board after the stat strip. Order is Henry, 266K views, then Henry, 56K views. Same creator twice is intentional: both windows are verified Liftoff product footage. 266K is the Instagram Reels-grid count as displayed, not a Launchpoint aggregate, and that source is not on the public label. 56K stays the count already documented in `liftoff-clip-board-2026-11`. The new files are `public/videos/liftoff-henry-266k.mp4` (909,373 bytes, sha256 `16195631c594d7b86a52f446cb759b965914322cb88beb818e0638933d73fa9d`) and `public/videos/liftoff-henry-266k.jpg` (84,203 bytes, sha256 `ca00a58ac8595a770f505d3b58cb5d5c018b4142f36a46c83ef535fb752dc981`). They were copied as supplied and not re-encoded. The mp4 is 6.000s, H.264 High, 720×1280, yuv420p, bt709, 30fps, silent, `+faststart` (`moov` at 32). The poster is the supplied frame: Gold I Bench Press Liftoff UI, “like gold on liftoff.”, BRING IT ON! The existing `/videos/liftoff-henry.mp4` and `.jpg` (the 56K clip) were not replaced.

`/case-studies/higgsfield` now uses the same `leadClips` board, after the stat strip and before the story. Order is Kelly Zhao, 2.2M views, then Kelly Zhao, 1.1M views. The after-story slot was removed so she is not on the page twice, and the old “TikTok” figcaption is gone. The label stays “Kelly Zhao”. 2.2M is the existing Launchpoint clip, `/videos/creator-kelly.mp4` and its existing poster, and those files were not replaced. 1.1M is the Instagram Reels-grid count as displayed. The new files are `public/videos/higgsfield-kelly-1.1m.mp4` (720,956 bytes, sha256 `f3dfd6fc9b92840b7c0322ccf04a607a0c867ad472881027ce79d48bda7ed246`) and `public/videos/higgsfield-kelly-1.1m.jpg` (67,565 bytes, sha256 `b6e09aa423f953caad3a2eaf43bfad9316a48d1c744f30c10230502b93a73e5a`). They were copied as supplied and not re-encoded. The mp4 is 6.000s, H.264 High, 720×1280, yuv420p, bt709, 30fps, silent, `+faststart`. The window is source 12.0–18.0s: it starts on higgsfield.ai/mcp, shows the Higgsfield auth login mid-clip, and ends on the Connectors list with “connected”. It does not include the later “go into Claude” beat. The poster is the supplied “Higgsfield auth login” / “Connect Higgsfield to your workflow” frame.

Other accounts and clips were left off. @lifttard.liftoff, @annatradesss, @daniel.liftoff, Tel, Caden, and EJ Mae Palafox were not added. Henry’s 784K gym-meme was left off because it is a hashtag only, with no Liftoff product in frame. Kelly’s 1.2M was left off because that window shows Claude, not the Higgsfield UI. Kelly’s 511K and 498K were left off.

From 768px a two-clip board adds `.is-two`. `.is-one` still applies only when the board has one clip. `.is-two` sets two columns whose width is two four-up cells plus the 28px gap between them: `(min(1080px, 100vw - 96px) - 84px) / 2 + 28px`, with `margin-left: 0`, so the tiles match one cell of the Krea and fomo board and sit under the heading. They do not stretch across the 1080px board. Below 768px they are the two cells of the phone board. The stat strips stay in the 720px measure.

## topic: liftoff-daniel-147k-2026-11 — _2026-11-13_

A third clip was added to the Liftoff board only, between the two Henry clips. Order is Henry, 266K views, then Daniel Yun, 147K views, then Henry, 56K views. Daniel Yun is the Instagram display name of @daniel.liftoff. 147K is the Reels-grid count as displayed, the same source as Henry’s 266K. The handle and any post URL stay off the page. The product in frame is the late OLYMPIAN Bench Press card. Higgsfield, the Liftoff story, the Wassim Bouchelouh quote, and the stat strip were not changed.

The files were copied as supplied: `public/videos/liftoff-daniel-147k.mp4` (962,107 bytes, sha256 `5db16d6c3abeadf31f13b925499a4b90ec450bc13f5f574446491cee51dca8ce`) and `public/videos/liftoff-daniel-147k.jpg` (81,469 bytes, sha256 `03fd46fff19021f70a4734a1516fbdbe18c5df92eed6c5cc2b37617472534e9e`). The window is source 8.25–14.25s. The poster is the encoded 5.70s frame: “i'm ranked Olympian” and the Liftoff card, 301lbs × 31.

The other three @daniel.liftoff reels stayed off: 1.2M lock-screen, 383K calorie-tracker, and 20.5K gym. None shows the Liftoff product. @annatradesss still has no Liftoff footage.

From 768px a three-clip board adds `.is-three`. `.is-two` still applies only when the board has two clips. The row width is three four-up cells plus two 28px gaps, `3 * ((min(1080px, 100vw - 96px) - 84px) / 4) + 56px`, with `margin-left: 0`. At 1440px each tile is 249px and the row is 803px. Below 768px the three tiles are cells of the phone board.

## topic: internal-dashboard-copy-2026-11-12 — _2026-11-13_

Daniel Yun approved a copy rewrite of the homepage `#dashboard` bodies from `internal-dashboard-2026-11` on Nov 12, 2026. Headings stayed “An internal dashboard.” and “Creator tools.” Layout and CSS were not changed. Paid ad spend stayed billed separately.

The left body is now: “Every creator, video, account, and view is tracked live in one dashboard. We pay creators from it, target Tier 1 countries, turn organic posts into paid, and run the ads, all from there.” The right body is now: “Creators get auto-DMs, an auto-poster, Doomscroller, an AI editor, and trial reels, so they can focus on the content itself. That focus is what produces the quality.”

The reporting FAQ kept the Slack sentences. Only the dashboard sentence changed, to: “We also run campaigns from an internal dashboard, where every creator, video, account, and view is tracked live.” `public/llms.txt` carries the same facts in one bullet. The dashboard still has no product or vendor name.

## topic: audit-fixes-2026-11-13 — _2026-11-13_

A November 12, 2026 audit of vocreations.com. Locked hero copy, quotes, clip boards, dashboard copy, layout, and brand were left as they were.

**Krea engagement rate.** 4.7M engagements on 130.6M views is 3.6%, not 4.7%. The homepage AI creative platform card, the Krea case-study stat, and the Krea “why it worked” sentence now say 3.6%. The 4.7M engagements and the 130.6M views were not changed. The sentence still says that rate across 130M+ views means people were not just scrolling past, and it still names the comment-section effect. No new benchmark was added. Blog posts, `llms.txt`, and JSON-LD did not state 4.7%.

**Leaderboard HTTP 500.** A cookieless `GET /leaderboard` on production returned HTTP 500 with `x-vercel-error: MIDDLEWARE_INVOCATION_FAILED`. `updateSession` runs only for `/leaderboard` and `/auth`, and `createServerClient` throws when `NEXT_PUBLIC_SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_ANON_KEY` is empty, and also when the URL is not a valid http(s) URL. `lib/supabase/env.ts` treats both cases as not configured. With no session cookie, `getUser` does not call the network, so the 500 happens before a session check. This environment cannot read the Vercel project env, so which of the two values is unset on production was not confirmed. `lib/supabase/env.ts` now skips client creation when either value is missing. The middleware catches a later auth failure and continues. `/leaderboard` and `/leaderboard/login` render an unavailable screen (HTTP 200, still `noindex`) instead of HTTP 500. When both values are set and there is no session, `/leaderboard` still redirects to the login page. The window-math tests were not changed.

**Case-study share cards.** `/case-studies/fomo`, `/liftoff`, `/higgsfield`, and `/krea` already set Open Graph title, description, and URL from each study’s title and description. Twitter title and description were unset, so they inherited the homepage strings from `app/layout.tsx`. `caseStudyMetadata` in `lib/case-studies.ts` now sets `twitter:title` and `twitter:description` from those same existing strings. No new marketing copy was written.

**Under 1,000 views.** The blog line in `/blog/ugc-vs-paid-ads-app-growth` stayed: “When it doesn't, you don't pay for it: videos under 1,000 views don't count toward your CPM.” `/terms` and `/refund-policy` did not say this. Each gained one sentence: “You do not pay for videos under 1,000 views: they do not count toward your CPM.” No other remedy was added. `termsUpdated` and `refundUpdated` moved to 2026-11-13, which is what `app/sitemap.ts` uses for `lastmod`.

## topic: hero-ring-light-2026-11 — _2026-11-13_

The hero VO monogram gained a ring-light gloss. The box did not move or resize. Copy did not change. The mark stays hidden under 1024px, flush right, top aligned with the tall letters in “make them remember.” The matte silver ink stayed `#C4C8CF`, painted by the same SVG mask that used to live on `.hero-mark::after`. That mask moved onto `.hero-mark-ink` inside `.hero-mark-face` so the highlight and the ink share one float. The 8.5s, 10px float stayed on the face, and it still turns off for reduced motion and when `html.js-motion` is absent.

`components/HeroMarkGloss.tsx` is the only new surface. It rasterizes `public/brand/vo-logo.svg` once, blurs the alpha into a height map, and derives normals in a tiny WebGL1 shader. The highlight is a cone around a light axis, so it reads as a ring-light reflection on lacquer rather than a point spotlight. The shader writes white with alpha and nothing else: no tint, no pink, no accent. At rest the canvas is clear, so the mark matches the static mask. The axis eases toward the pointer anywhere in `.hero-shell` (about 0.26s), and the gain eases in and back out when the pointer leaves. A coarse pointer, or a device without hover, gets a slow sine drift instead. The loop starts only after the intro overlay finishes (or immediately when that overlay does not play), then only while the mark is on screen and the tab is visible. Device pixel ratio is capped at 2. There is no three.js and no new dependency.

`prefers-reduced-motion: reduce` never creates a context. A missing WebGL context, a context loss, or a failed logo read leaves the CSS mask. The canvas is `aria-hidden`. The hero mark was already `aria-hidden`. Nav and footer keep `aria-label="Vo Creations"`. The intro overlay was not changed.

## topic: hero-ring-light-2026-11 — _2026-11-13_ (lost context and catchlight)

The first pass left a lost WebGL canvas in the page. Resizing from desktop to below 1024px and back, or turning on reduced motion while the light was running, called `loseContext()` on that same canvas. The browser then painted its lost-context box over the silver, and the next start received the already-lost context, so `data-gloss` landed on `fallback` or `static` with the box still visible.

Each start now creates a new canvas and appends it only after the context succeeds. Teardown removes that canvas before releasing the context. The canvas stays `display: none` unless `.hero-mark-face[data-gloss="live"]`. A `webglcontextlost` event sets `fallback` and drops the canvas, so the ink shows. Coming back to desktop, or turning reduced motion off, starts on a fresh canvas.

The highlight was also a slope-space ring, which traced every bevel, and a wide halo that washed the face near white when the pointer sat far from the mark. The shader now lights only the bevel facing the pointer. The color is `#F2F5FA`. The coverage mask starts at 0 so the catch reaches the glyph edge. Pointer offset is the pointer's place across `.hero-shell`, from -1 to 1 on each axis, so the left side of a 1440px hero is not one clamped value. The draw loop stops once the light has eased to a still pointer. Coarse-pointer drift keeps the 0.28 and 0.17 rates (about 22s and 37s) and fades out after three of the shorter cycles.

## topic: hero-ring-light-2026-11 — _2026-11-13_ (visible arc)

The 0.34 cap left the arc too faint to see: under 2% of the glyph rose more than 20 levels. The same facing test stayed. A steep core on the sharper bevel, a narrower mid band, and a shoulder near 0.1 now stack inside a 0.9 cap, still in `#F2F5FA`, so the hot pixels land near `#E6E9EE` to `#EEF1F5` and the flat face stays silver. The context-loss canvas swap, the hero-wide pointer map, the idle stop, and the drift fade were not changed.

## topic: a11y-privacy-2026-11 — _2026-11-17_

Non-visual accessibility and privacy fixes. Layout, color, locked hero copy, and files already in `public/` were left as they were. No file in `public/` was deleted.

**Duplicate clip set.** `components/WorkCarousel.tsx` renders the creator row twice so the marquee can loop. The second set was `aria-hidden`, and it also passed the boolean `inert` prop. React 18 drops that boolean (it warns and omits the attribute), so the hidden play buttons stayed in the tab order. The second set now sets `inert=""` in the markup and sets the attribute on the element again after mount. The first set is unchanged.

**Mobile menu.** The editorial header (every marketing page) and the unused bar nav both keep `aria-expanded` on the toggle and point `aria-controls` at `mobile-menu`. Escape closes the menu and moves focus back to the toggle. Tab and Shift+Tab cycle inside the open menu. The closed bar-nav panel is `inert` so its links are not tab stops. The open editorial panel is the same absolute block as before. It stays in the DOM with the `hidden` attribute while closed, so the control id exists and the closed panel takes no space.

**Main nav.** Header links are inside `<nav aria-label="Main">` on the editorial header. The bar nav already was a `nav` and now has the same label. The logo and the Book a call control stay outside that editorial nav.

**Comparison table.** `ArticleTable` gives an empty column header the visually hidden name "Feature", and the scroll wrapper is `tabIndex={0}` with `role="region"` and the table caption as its `aria-label`. The pricing table uses the same component. Its headers were already filled, and it gained the same scroll region.

**Clip names and links.** Homepage embed play buttons name the platform and the view count when a count is on the clip (`Play Instagram, 2.1M views`). A creator name is included when the clip has one (`Play Name, 2.2M views`). Hosted file clips still have no play button. "Read the case study" links use `aria-label="Read the case study, Krea"` (and the same shape for fomo, Higgsfield, and Liftoff). The client is named, and the visible words stay inside the accessible name so the link does not fail label-in-name. fomo stays lowercase. The decorative ↗ glyphs on the homepage and the blog closer are `aria-hidden`. The space before each glyph is a non-breaking space inside that span. A normal space next to the span collapses, and the line would shift by 4px.

**Self-hosted media.** `/blog/text-on-screen-ugc` uses `public/thumbs/xL3zWBso9mw-hqdefault.jpg`, the same `hqdefault` frame previously loaded from `i.ytimg.com` for `xL3zWBso9mw`. `/leaderboard` loads Tabler Icons 3.7.0 from `public/fonts/tabler/tabler-icons.woff2` through `public/fonts/tabler/tabler-icons.css`, linked from `app/leaderboard/layout.tsx`. A CSS `@import` was not used: the built stylesheet places imports after other rules, and browsers ignore those. The CSS file keeps only the glyphs the board uses. The design prototype HTML was not a route and still points at the CDN.

**Privacy.** `/privacy` gained the Do Not Track sentence, a Cookies section (`_ga`, `_ga_1TESF8060F`, up to 2 years, the Google opt-out add-on, the leaderboard session cookie, and the `vo-intro` sessionStorage key), the video-host sentence, and the California sentence. `privacyUpdated` moved to 2026-11-17, which is what `app/sitemap.ts` uses for `lastmod`. The session cookie name is not hardcoded: `lib/supabase/client.ts` calls `createBrowserClient` without `cookieOptions.name`, and `@supabase/supabase-js` builds `sb-${hostname.split(".")[0]}-auth-token`. This checkout has no `NEXT_PUBLIC_SUPABASE_URL`, and the production leaderboard was rendering the unconfigured screen, so the page states that pattern instead of inventing a project ref. A long value is split by `@supabase/ssr` at 3180 characters into `.0`, `.1`, and so on. The default cookie `maxAge` is 400 days.

## topic: creator-paths-2026-11 — _2026-11-17_

The refund policy said “The public mentorship program is discontinued, and this page does not offer a mentorship refund.” Mentorship is active. That sentence is now “Mentorship is active. This page does not offer a mentorship refund.” The rest of the policy stayed. `refundUpdated` moved to 2026-11-17, which is what `app/sitemap.ts` uses for `lastmod`. A repo search found one other public line that treated the program as over: the `/mentorship` 410 body, “The creator mentorship signup used to live here. Vo Creations is now the agency site.” That body now says the old signup URL was removed and that mentorship is active, and it links to `/#creators`. The route still returns 410. “The in-house UGC agency backed by elite mentorship” was left as-is.

Playkit’s homepage keeps brands on the book-a-call path and puts a second audience in its own block just before the founder closer, with that path also in the nav. The homepage gained `#creators` in that spot, above the closer and below the journal. It is two columns from 768px, stacked under that, on the existing `#0B0D12` field. For brands says “Book a 30-minute fit call.” and uses the existing “Book a 30-min fit call” button. For creators says “Join the mentorship. Join the Discord community.” with those two labels as buttons. The mentorship link is `https://vocreationsconfirmationportal.com/`. The Discord link is `https://discord.gg/sZPxkg2bwW`. Both, and the brand button, open in a new tab with `rel="noopener noreferrer"`. No new stat, price, or promise was written. The dashboard still has no product or vendor name. The locked hero copy and hero design were not changed. The editorial nav and both footers gained “For creators”, pointing at `/#creators`. `public/llms.txt` lists the same two creator links and the corrected refund line. The hover lift on these buttons is turned off when reduced motion is on.

## topic: creator-paths-2026-11 — _2026-11-17_

A designer review of that split kept the two columns and asked the brand side to stop repeating the closer. The brand column now says “Tell us about your app, and we'll tell you honestly if we're a fit.” The action is the text link “Talk to us”, which scrolls to `#closer`. The closer section gained that id. Its filled “Book a 30-min fit call” button stayed, and it is the only filled brand button in that pair of sections.

The creator column now says “Learn UGC through Vo's mentorship, then keep building alongside other creators in the Discord.” “Join the mentorship” stays the one filled pill, still opening `https://vocreationsconfirmationportal.com/` in a new tab. “Join the Discord” is a text link to `https://discord.gg/sZPxkg2bwW`, also a new tab. The band dropped its custom padding and uses `.band`: 72px, and 104px from 1280px. A “Two paths” label sits above the columns. The column headings use the same `.display` size as the other section h2s. Locked hero copy and hero design were not changed. The refund sentence, the nav, and the footer link were not changed.

## topic: homepage-finish-2026-11 — _2026-11-17_

The homepage was tightened without new stats, quotes, or a dashboard vendor name. fomo stays lowercase. Hero wording stayed, including “make them remember.” and the biggest-numbers line.

**Two paths.** `#creators` still sits above the closer. For brands now leads. Its action is the filled pill “Book a call”, the same `btn-talk` style as the other primary buttons, opening `https://calendly.com/vocreations/vo-creations-agency-discovery-call` in a new tab with `rel="noopener noreferrer"` and a screen-reader note that it opens in a new tab. The column copy stayed: “Tell us about your app, and we'll tell you honestly if we're a fit.” “Join the mentorship” is an outline pill (`.paths .btn-line`) to `https://vocreationsconfirmationportal.com/`. “Join the Discord” stayed a quieter text link to `https://discord.gg/sZPxkg2bwW`. This supersedes the “Talk to us” scroll and the filled mentorship pill in `creator-paths-2026-11`. The nav and footer “For creators” links were not changed.

**Repeated copy.** The two-week paid trial, top 1%, and weekly coaching idea was on the Training step, in “Approvals, quality, and ownership”, and in the pricing Creators column. The approvals section was removed. Its unique lines moved into How it works as the third column, “Approvals and ownership”: the core team of four approves every script and video before it posts, Vo handles takedowns and re-edits, the client owns every video, and creators own their accounts. The trial line was not copied again. It remains on the Training step and in the pricing Creators column, twice. `#quality` is the id on that column, so the old hash still lands in How it works.

**Dashboard.** The text-only `#dashboard` band was removed. The same facts now sit under the Slack card inside `#reporting`: every creator, video, account, and view is tracked live, along with the rest of the metrics; payouts, Tier 1 targeting, turning organic posts into paid, and running the ads happen there; creators get auto-DMs, an auto-poster, Doomscroller, an AI editor, and trial reels, so they can focus on the content itself, and that focus is what produces the quality. `#dashboard` is the id on that block. The reporting FAQ was left as written. `public/llms.txt` carries the metrics clause and the approvals lines. The dashboard still has no product or vendor name. Paid ad spend stayed billed separately.

**Monochrome.** The green budget squares in `public/proof/slack-report.png` and `.webp` were recolored to `#C4C8CF`. The empty gray squares stayed. The closer dropped `closer-chrome.avif` / `.webp` and the reflection. It now masks `public/brand/vo-logo.svg` in `#C4C8CF`, the same matte ink as the hero. The hero ring light was not copied onto the closer. Blog thumbnails and Open Graph cards still use the chrome monogram.

**Small items.** At 1440px the biggest-numbers line uses a 36em max-width, and a non-breaking space keeps “organic views.” together, so “views.” is not alone on a line. The words were not changed. Every Calendly control on the homepage, the four case studies, and the blog says “Book a call”. “UGC agency vs in-house”, “How the math works”, and the case-study links, including “UGC vs paid ads” and “UGC for AI startups”, use `.text-link` (underline, offset, `#EEF0F4`).

## topic: homepage-finish-2026-11 — _2026-11-17_ (designer pass)

A designer review of the first pass scored 9 out of 10. Two fixes followed. Below 768px `.paths article` padding changed from `28px 0 0` to `28px 0 36px`, so the brand pill clears the hairline under it. `.paths article:last-child` stayed `border-bottom: 0`. From 768px the two-column padding still replaces that rule, so 1440px is unchanged. The closer pill and the $50K line were not moved.

“Creators own their accounts” was in Posting (step 03) and in the Approvals and ownership column. It now stays only in that column. The FAQ ownership answer was left as written. The phone hero was checked at scroll position 0. The eyebrow sits fully below the sticky header, ahead of “make them remember.”

## topic: homepage-notion-2026-11 — _2026-11-17_

The homepage detail blocks became disclosures so the page reads as a short stack, with the long explanations one click away. How it works, Daily reports, Creator tools, and FAQ each use `components/NotionToggle.tsx`: a `<details>` whose summary is a headline plus one line, and a silver chevron that rotates 90 degrees when open. The panel stays in the server HTML. `::details-content` animates height over 200ms. `prefers-reduced-motion: reduce` turns that transition off. Enter and Space toggle the summary. Focus uses the existing 2px outline.

`#quality` stayed on the Approvals and ownership block inside How it works. `#dashboard` stayed on the internal-dashboard copy inside Daily reports. Creator tools moved out of that block into its own disclosure (`#tools`). A hash that points at a disclosure, or at anything inside it, opens that disclosure and scrolls to the target. That covers `#process`, `#quality`, `#reporting`, `#dashboard`, `#tools`, and `#faq`. FAQ questions are nested disclosures and start closed. FAQPage JSON-LD still maps every `agencyFaqs` question and answer. No answer text was rewritten.

The sentence “Campaigns start at $50K+ a month. First posts go live in 10–14 days.” had been in How it works and again in the closer. It now appears once, as the line under “What $50K+/month buys”. The closer keeps the headline, the emails, and “Book a call”. The two-week paid trial and the top 1% line stayed on the Training step and in the pricing Creators column, twice. “Creators own their accounts” stayed in Approvals and ownership and in the ownership FAQ. “Videos under 1,000 views don't count toward your CPM” stayed in the pricing Terms column and in the investment FAQ. The dashboard paragraph was not rewritten and names no vendor. Creator tools keeps the same tool names in the summary. The panel keeps the two claims that followed them: creators use the tools so they can focus on the content itself, and that focus is what produces the quality.

Repeated lead-ins were cut. The stuck columns dropped “Paid keeps getting pricier.”, “In-house creator programs stall.”, and “Agency ads look like ads.” The Creator work line dropped “from our trained creator network”. The pricing included column dropped a second “$50K+ a month.” opener. The terms column dropped a second “90-day minimum, then month to month.” because the Minimum line above it already says that. Hero lines, stats, quotes, result figures, client names, and the four team bios were not changed. fomo stays lowercase. Calendly labels stay “Book a call”.

## topic: homepage-notion-2026-11 — _2026-11-17_ (review)

The chevron moved in front of the title. It is a 15px SVG with an 11px gap, at 60% opacity, rotating 90 degrees when open. Hover turns the title `#fff` and the chevron fully opaque. Focus-visible is a 1px `#C4C8CF` ring, 4px offset, 6px radius. FAQ questions use that same SVG. Reduced motion still drops the transitions.

The section h2 moved out of the summary. The summary’s accessible name is `aria-labelledby` pointing at that h2 and the one-line. Clicks on the title pass through to the summary.

Daily reports stopped being a disclosure. The open section is the headline, the existing Slack card, and “Each week we double down on the top videos.” The metric rows left that section. The dashboard paragraph moved into a disclosure under the card. `#dashboard` is that disclosure, so the hash still opens it. The $50K pricing sentence was not edited.

FAQ joined the same hairline stack, with 64px between its lower hairline and “UGC insights.” Collapsed one-liners were trimmed from words already on the page. At 15.5px, a 390px column fits about 46 characters, so the lines stop short of 60 where a longer line would wrap. The featured UGC insights image was checked after it loaded. It renders the chrome mark and the post title.

The bare dashboard toggle’s 28px offset had been on the details element, so the heading sat above the chevron and the hairline cut the title. That offset moved to `.notion-shell.is-bare`. The details keeps only its top border. Summary padding and the heading’s top margin both read `--notion-pad` (18px). The line under the Slack card has 18px above it and 26px below it, before that hairline. The Slack image loads eager.

## topic: homepage-rebalance-2026-11 — _2026-11-25_

The Notion pass had hidden the lines that sell. Approvals and ownership came back out of the How it works disclosure into a strip between `#results` and `#reporting`. `#quality` is that strip. The heading is “Approvals and ownership.” The three columns use the existing sentences, in this order: the core team of four approves every script and video before it posts, the client owns every video, and Vo handles all takedowns and re-edits. “Creators own their accounts.” stayed in the How it works column, and in the ownership FAQ. The Posting step still does not repeat it.

Daily reports went back to the pre-toggle split. The heading is “Daily reports in your Slack.” The three rows are “Spend vs budget”, “Views · posts · CPM · engagement”, and “Top creators, last 7 days”, each labeled Daily. From 1024px the Slack image is the 55% column and the copy is the rest. Below that it stacks, copy then image. `loading` stayed `eager`. The line under the image, “Each week we double down on top videos.”, came off. The Reporting step still says “Each week we double down on the top videos.”

How it works, the internal dashboard, and FAQ now share one `.notion-stack`. One hairline separates each row, inset to the rail, with the 18px summary padding and no bare offset and no 64px gap before the journal. Toggle titles stay the smaller size. Section headings outside the stack stay `.display`. `#dashboard` is still the dashboard disclosure, so that hash still opens it and scrolls to it. `#process` and `#faq` do the same. `#tools` is no longer a disclosure. The creator-tools paragraph moved into the For creators card, under the mentorship sentence, and kept both sentences: the tool names, the focus line, and “That focus is what produces the quality.” The dashboard paragraph was not rewritten and still names no vendor.

The underlined “Book a call” after Results became the hero’s filled `btn-talk` pill. `#pricing` ends with the same pill, after the three columns. Both open `https://calendly.com/vocreations/vo-creations-agency-discovery-call` in a new tab. The visible label is “Book a call”. The $50K+ pricing copy was not edited. Hero copy was not edited. No stat, quote, client name, or figure changed. fomo stays lowercase. `public/llms.txt` was left as written, because the facts did not change.

## topic: homepage-rebalance-2026-11 — _2026-11-25_ (review)

A design review of that pass asked for six layout fixes. `.report-band` padding became `28px 0 48px`, and `36px 0 64px` from 1024px, so the Slack image no longer sits on the How it works hairline. The approvals strip stays one column until 1024px, then three. The How it works column that only says “Creators own their accounts.” is labelled “Ownership”. The For creators tools line is “Auto-DMs, an auto-poster, Doomscroller, an AI editor, and trial reels.” `#tools` is that article. From 768px each path card is a column and the action row uses `margin-top: auto`, so the buttons share a baseline. The Results booking control went back to the underlined `btn-book` link. The filled pill stayed at the end of `#pricing`. `.editorial [id]` scroll margin moved from 88px to 112px. The $50K+ copy and the hero copy were not edited.

## topic: next-font-ci-retry-2026-11 — _2026-11-25_

The GitHub `build` check failed on `f3048a8` with `TypeError: Cannot read properties of null (reading '1')` in `next/font`'s Google loader. The homepage change was not the cause. Google Fonts sometimes returns an extensionless `/l/font?kit=` URL, and Next.js 14.2.35 assumes every font URL ends in `.woff2`. That is [vercel/next.js#99114](https://github.com/vercel/next.js/issues/99114). The Vercel preview for the same commit built. `.github/workflows/build.yml` now retries `npm run build` up to three times and deletes `.next` between attempts. The Next.js version was not upgraded.

## topic: homepage-impact-2026-11 — _2026-11-26_

A review of the live homepage scored it 7.1/10 and called the page flat: the clip fan started below the first screen, `1B+` and the CPM guarantee were sentences, and the same left-heading rhythm repeated. This pass changed layout and which existing lines stay visible. It did not add a stat, quote, client, or title.

**Video.** From 1280px `.hero-frame` is two columns. The lockup is the left cell and `HeroCarousel` is the right cell, so the front card sits beside the headline. The serif mark hides at that width because the fan occupies its old slot. From 1024px to 1279px the mark still sits beside the lockup, and the carousel stacks under it. Under 1280px the carousel is between the headline and the “Book a call” button. From 1280px the fan is clipped to that column (`overflow: hidden`, card 232px) so the side cards do not cover the lockup. The front MP4 waits for `creator-01.jpg`, for the carousel to intersect, and for the window `load` event, then mounts on idle (timeout 800ms) with `preload="metadata"`. Only the front slide and its two neighbors render posters at first. The other posters stay off until the fan rotates to them.

**Proof.** `#results` is now the band under the hero, background `#E6E8EC`, type `#0B0D12`. The heading is `1B+` at `clamp(96px, 20vw, 360px)` with the label `organic views`. Four receipt tiles scroll-snap. Their labels, figures, and lines are indexes into the existing `results` array: fitness `174M+` with “views in 90 days”, “$0.82 average CPM”, and “May 1 – Jul 31, 2026”; creative `130M+` with “views in 12 weeks”, “Under $3 CPM”, and “Jul 28 – Oct 18, 2026”; video `72M+` with “views in 35 days”, “~$0.96 CPM”, and “Jun 29 – Aug 3, 2026”; finance `3M+` with “users, up from 625K in June”, “Sub-$4 CPM”, and “Aug 21, 2026”. The five category cards, including the test prep `$968K` card, moved into the existing Notion disclosure “See all the numbers.” (`#results-all`). The band does not name a client. The hero proof strip came off, because it repeated those rows.

**Contrast.** “Your target CPM, guaranteed.” is its own full-width block. The supporting line is the existing “Videos under 1,000 views do not count toward your CPM.” That sentence left the hero subline and the pricing Terms paragraph. The investment FAQ and the closer still say the guarantee. The named block is Krea, because that study has eight hosted clips and the stronger quote. It uses `krea-cat-vancity` (Cat Vancity, 4.8M views), the Miguel Lara quote already in `quotes`, and three lines from the AI creative platform card (`views in 12 weeks`, `Under $3 CPM`, `4.7M engagements, 3.6% rate`). It links to `/case-studies/krea`. The clip mounts when the figure is in view.

**Repetition.** `$50K+` stays on the pricing figure and in the investment FAQ. The pricing heading is “What the month buys”. The old lede under that heading came off. Fit now says “Ready for the monthly fee.” and “Budgets under the monthly fee.” The Creators, What’s included, and Terms columns moved into `#pricing-detail`. `#stuck` is one sentence under the hero stats, combining the three old paragraphs, including “20 polished ads” and “5–10 creators”, plus the existing “UGC agency vs in-house” link. The three-column stuck section is gone. The anchor still resolves.

**Silk.** The drifting sheet stayed, but its wrapper changed from `absolute inset-0` (as tall as the document) to `fixed inset-0`. A page-tall sheen was resizing with the document and Lighthouse scored that as a full-viewport layout shift. `will-change: transform` came off the sheet and the sheen. The motion is still transform-only, and it still stops when reduced motion is on.

**Intro.** The first-load mark animation stayed. The overlay behind it is transparent instead of a solid `#0B0D12` field, so the hero poster is not covered for the 1.9s fade. The mark still fades out with the overlay.

**Fonts.** `next/font` no longer preloads Inter, Inter Tight, JetBrains Mono, or Instrument Serif. The files still load from the stylesheet. The preload links were sharing the hero poster's priority and Lighthouse's mobile simulation treated that queue as the LCP.

## topic: homepage-impact-2026-11 — _2026-11-27_ (review)

A design review of the first impact pass scored it 6.5 and asked for the locked hero back, except the fan move and the booking-button placement.

The hero subline is “1000+ vetted in-house creators.” and “We guarantee your target CPM.” again. The four-line hero proof strip is back. The VO mark shows from 1024px, including at 1280px. The biggest-numbers line is 20px in `#C9CDD4` again. The booking pill sits under that subline, left aligned. “Pause rotation” is an icon button on the fan with that accessible name. `#stuck` is one sentence under the 1B+ band, not inside the hero. The two-column fan starts at 1024px so a 1024×768 screen can still show the clip and the button.

`$50K+` is back in the pricing heading and in the fit lines. The pricing lede is only “First posts go live in 10–14 days.” The terms column again says we guarantee the target CPM and defines CPM. The investment FAQ still has the other `$50K+`.

From 1280px the four receipt tiles are one grid. Under that they scroll, with a right-edge fade and a “n / 4” cue. The 1B+ band stays `#E6E8EC` and the type is capped so the band is about 560px. The guarantee band is about 360px. The Krea block is `#0B0D12` with the clip, the Miguel Lara quote, and “Read the case study”. It does not repeat 130M+, the 12 weeks, the CPM, or the engagement line, and it does not label the creator. Under 1024px the clip is `min(72svh, 560px)` tall. The intro overlay is solid `#0B0D12` again. Mobile team and journal scrollers fade at the right edge.

## topic: homepage-impact-2026-11 — _2026-11-27_ (second review)

A second review scored the pass 7.6. The VO mark moved into the meta row of `.hero-frame` (`grid-area: meta`, 56px, no margin) so it no longer sits between the lockup and the fan. At 1440 the biggest-numbers line is `white-space: nowrap` so it does not break after `1B+`. The words and the 20px `#C9CDD4` styling stayed.

The four receipt tiles left `#results`. They repeated the hero proof strip. The band keeps `1B+`, `organic views`, and the “See all the numbers.” disclosure. The booking link under that disclosure came off. The figure scale is `clamp(120px, 16vw, 280px)`.

The Krea clip no longer shows its view-count chip. The stat dots (`.ed-dot`) came off the hero counters.

The pricing heading and both fit lines were already the same characters as `17b0f7a`: “What $50K+/month buys”, “Ready for $50K+ a month.”, and “Budgets under $50K a month.” They were not edited again.

## topic: named-stories-2026-11 — _2026-11-27_

Daniel lifted the anonymized Results rule and asked for rows in the MediaMaxxing pattern: a brand, one specific result sentence, and a playing clip. `#results` is now four rows. Krea: 130M+ views in 12 weeks at under $3 CPM, with 4.7M engagements, and still growing (`lib/case-studies.ts` Krea stats, clip `krea-cat-vancity.mp4`). Higgsfield: 72M+ views in 35 days from 45 creators, at about $0.96 CPM (Higgsfield stats, clip `creator-kelly.mp4`). fomo: #3 in US App Store Top Free Finance, with 3M+ users, up from 625K in June, at under $4 CPM (fomo stats, clip `fomo-timmy-pham.mp4`). Liftoff: 174M+ views in 90 days at a $0.82 CPM, from 50 creators, with zero paid ads (Liftoff stats, clip `liftoff-henry-266k.mp4`). The footnote is “Figures from Vo Creations campaign data, Nov 2026.” The separate Krea block came off so 130M+ is not repeated under the rows. A later pass made each row a giant numeral (`130M+`, `72M+`, `#3`, `174M+`) with two clips at 320px from 1440px. Krea, Higgsfield, and Liftoff use a left-crop of the Trusted By lockup beside the typed name. fomo’s file is the word itself, so that wordmark is the name. Krea’s 4.7M is engagements on 130.6M views (`lib/case-studies.ts`). The 4.8M chip was Cat Vancity’s clip views, a different figure, and it is not on the row. A review pass wrapped the numeral and the line in one copy track so a flipped row keeps a flexible text column, raised the numeral to `clamp(96px, 10vw, 168px)`, and recast “Results.” as a 13px uppercase kicker so it does not compete with the numbers. Support lines now read “~$0.96 CPM”, “under $4 CPM”, and “$0.82 avg CPM”. A later pass pins the numeral to the top of the row and the brand line to the bottom from 1024px, and restores the fomo line to “3M+ users, up from 625K in June, at under $4 CPM.” Flipped rows right-align that copy so the number and the brand share the outer edge. The hero then dropped both eyebrows, the large VO watermark, and the 1000+ support line (the count stays in the stat row and in pricing). The support line is “We guarantee your target CPM, then optimize every video for installs and lower CAC, not just views.” That framing is also on the guarantee band, the investment FAQ, the pricing terms, `llms.txt`, and the site description. It does not guarantee CAC, CPI, or installs. The hero proof strip keeps three deck figures and drops the finance row, which the fomo results row already states. Those three sit in their own full-width row from 1024px, under the lockup and the fan, and the 1B+ band has its own hairline under them. On a phone the CPM line and the booking button come before the clip fan. The fan pause sits about 8px inside the front card. From 1024px to 1279px the biggest-numbers line stays on one line at 17px, and the gap above the guarantee line is 16px. The coaches line is a full-width row under both founders. The “10–14” stat uses an en dash. Chad Parian and Adam Chen left the homepage team, `llms.txt`, and the founder list. Daniel Yun and Thienvu Vo stay, with the coaches line under them. `#team` still anchors Our Team. The avg matches the hero proof line. The Liftoff case-study stat stays “$0.82, our lowest”. The unused proof-band and receipt CSS came out. The hero proof strip stayed anonymized. CookSAT’s $968K ARR stays in `llms.txt` and the organization description, and is not a homepage row, because no CookSAT clip is in the repo. Clips mount only while in view, muted, looping, `playsinline`, `preload="none"`, and stay posters when reduced motion is on. Each clip has a 44px pause control. Organization and Service descriptions and `llms.txt` name the four clients instead of the category labels.

**Polish.** The biggest-numbers line matches main again (20px, `#C9CDD4`). The words are unchanged. Hero counters are `clamp(40px, 4.2vw, 64px)` with 16px labels. `useCountUp` still paints the final value on the server. The replay runs for 800ms. Below 768px the team figures and the journal row scroll sideways. The editorial header already had a “Book a call” pill. After 8px of scroll it adds `.is-scrolled` so the bar is solid and the pill stays readable. Every Calendly control still says “Book a call” and still uses `https://calendly.com/vocreations/vo-creations-agency-discovery-call`. fomo stays lowercase. The dashboard is still unnamed. `public/llms.txt` was left as written.

## topic: mission-accents-2026-11 — _2026-11-30_

The ticker sits above the closer, not in the hero. It does not repeat the proof row or the closer’s 1B+ and target-CPM lines. It carries 10M+ installs and signups, 1000+ trained creators, the installs and lower-CAC line, and posting in 10–14 days. One hairline, a 40px edge fade, and a wrapped static row when motion is reduced. The duplicate track stays `aria-hidden`. It scrolls for 90s and pauses on hover. One screen-reader sentence is in the HTML. Section marks are the index only, in dim 11px type. `#results` reads “01  Results.” as its single heading. A pointer cursor was added for fine pointers only: a 6px off-white dot and a 32px silver ring that eases behind it and grows to 56px, with a faint off-white fill, over links, buttons, and video cards. There is no PLAY label. The native cursor stays. Reduced motion and touch get no custom cursor. The stat band still server-renders its final values and counts once over 1200ms. Each figure has a fixed `ch` width and tabular nums so the count does not shift the row. `10–14` stays an en dash.

## topic: hero-typing-2026-12 — _2026-12-03_

The hero headline types once per load. The words stayed “make them remember.”, “Organic UGC for AI and tech apps.”, and “That’s why we have the biggest numbers: 1B+ organic views.” Nothing is swapped or cycled. `components/HeroHeadline.tsx` reveals one character every 66–70ms, so the headline finishes in about 1.3s. It starts when `data-intro` leaves `play`, which is the end of the 1900ms veil. A return visit has no veil, so typing starts on load. It does not restart on scroll. A 2px `#C4C8CF` caret sits after the current character, blinks for about 2s after the period, fades, and is then `visibility: hidden`. The offer line, the biggest-numbers line, the support line, the booking button, the proof row, the stat band, the hero hairline, and the Results section stay hidden until the last character, then fade in over 0.55s. A load with any hash adds `hero-type-instant` in the head, before first paint, so the ghost headline, the copy, the hairline, and the target are already final when the browser scrolls. The same class skips the intro for that visit. An in-page anchor click or a later hash change still finishes the type immediately, before its scroll. Visibility flips on at once so the fade is visible, and the hidden button is out of the tab order. The stat band keeps its server-rendered finals and does not replay the count, so the reveal is one fade. The live line drops the collapsed `.l1` margin, and the last line keeps the `0.14em` padding from the old rise, with the same negative margin below 1280px, so the gap under “remember.” matches the previous headline. A hidden copy of the finished lines reserves the width and height, including a caret slot, so the type does not shift the page. The full sentence is in the server HTML, inside the h1, and the h1 `aria-label` repeats it. The typed overlay is `aria-hidden`. `prefers-reduced-motion` and no JavaScript leave the finished headline in place, with no caret. The older rise on those two words came off so it would not run under the type.

## topic: hero-offer-cycle-2026-12 — _2026-12-20_

The hero offer line now cycles four verticals: consumer apps, tech SaaS, AI apps, and prosumer apps. The visible sentence is “Organic UGC for [vertical].” The previous line “Organic UGC for AI and tech apps.” came off that slot. The biggest-numbers line, the support line, the booking button, and the custom cursor stayed. `components/HeroHeadline.tsx` does not start the cycle while “make them remember.” is still typing. It waits until that headline finishes and the offer block has faded in. On that fade, “Organic UGC for consumer apps.” is already complete, so the line never opens as an empty hole. Each finished phrase holds about 2.2s, then backspaces at about 35ms a character, pauses about 180ms, and types the next vertical at about 65ms a character. The period stays against the last letter, with no extra gap. A 2px `#C4C8CF` caret matches the headline caret and sits after the period. A hidden stack of all four finished phrases, plus a caret slot, reserves the offer box so switching between “AI apps” and “prosumer apps” does not move the lines below. Under 560px the prefix “Organic UGC for ” stays on its own line, which is where that phrase already wraps, so a shorter in-between string cannot hop back to one line. The offer `aria-label` is “Organic UGC for consumer apps, tech SaaS, AI apps, and prosumer apps.” The animated letters are `aria-hidden`. The server HTML, no JavaScript, and `prefers-reduced-motion: reduce` show “Organic UGC for consumer apps.” with no caret. A hash load or an in-page hash click still uses the `hero-type-instant` finish from `hero-typing-2026-12`; the cycle then starts from the already visible first phrase and does not block the scroll. A later pass stopped the two carets from overlapping. The headline caret no longer blinks for 2.5s after the period. It fades out over 320ms and is then hidden. The offer caret waits until 640ms after the headline finishes, which is after the 550ms offer fade and after that headline fade, so there is a short beat with no caret. A hash finish still hides the headline caret immediately, and the offer caret can start with the cycle.
