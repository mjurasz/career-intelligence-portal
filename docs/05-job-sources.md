# 5. Job sources: verification and integration design

Rule followed: **no integration is assumed to exist unless documentation confirms it; no CAPTCHA, login wall or rate-limit protection is bypassed; portals without an API are scraped only by opt-in experimental sources (§ 5.2a, § 5.2b).** Status verified in December 2026.

## 5.1 Portals named in the requirements

| Portal | Official public API? | Finding | What CIP does instead |
|---|---|---|---|
| **Pracuj.pl** | No | No public job-search API or developer programme. Employer-side integrations exist only for posting offers (partners). The site may serve anti-bot protection to non-browser clients. | **Browser import** (§ 5.2c), Pracuj.pl job-alert e-mails (IMAP adapter or `.eml` upload), single-offer import by URL (only if robots.txt allows; full text read from the page data because the JSON-LD has `description: null`), pasted text. Optional **experimental scraper** (§ 5.2a). |
| **No Fluff Jobs** | No | No documented public API or RSS. Only unofficial community scrapers exist. | Alert e-mails, URL import, pasted text. Optional **experimental scraper** (§ 5.2a). |
| **Bulldogjob** | No | No documented public API; a public RSS feed could not be confirmed. | Alert e-mails, URL import, pasted text. If Bulldogjob (or any board) offers an RSS feed you are subscribed to, the generic RSS adapter can read it. |
| **LinkedIn Jobs** | No (partner-only) | Job APIs are limited to approved Talent Solutions partners; the User Agreement prohibits automated access. `linkedin.com` is on CIP's policy block list for URL import. | LinkedIn job-alert e-mails (IMAP / `.eml`), pasted text. Optional **experimental search** without an account (§ 5.2b) or with the user's account (§ 5.2c). The LinkedIn profile link is stored only; use LinkedIn's "Save to PDF" export as a document. |

## 5.2 Implemented, documented sources

| Adapter | Documentation | Notes |
|---|---|---|
| **Jooble** (`jooble`) | Jooble API page (`jooble.org/api/about`, per-country domains) and "REST API documentation" in Jooble's help centre – `POST https://{host}/api/{key}` with `{keywords, location, page, ResultOnPage, radius}` | Official API. Free plan: 100 requests per day per key; one key per country domain (register on the Polish domain and set `apiHost`, default `pl.jooble.org`). Descriptions are snippets. Default config: up to 6 queries × 1 page every 12 h ≈ 12 requests/day. The Polish host was not tested against the live service; if the key is rejected, check `apiHost` matches the domain where the key was issued. |
| The [Jobs API](https://thejobsapi.com/) | [US job search](https://thejobsapi.com/docs/jobs) | In Sources choose **Try with free sample jobs** for a shared set of 500 US jobs refreshed daily at midnight UTC, without a login or key. Choose **Connect your account** for a US catalog search using account credits. Enter `{"apiKey":"your key"}` only in Secrets. For either option, use e.g. `{"title":"engineer","limit":10}` in Configuration and click Run on that source. Each run requests one page. Automatic and bulk fetches exclude both sources. |
| **Adzuna** (`adzuna`) | `https://developer.adzuna.com` – `GET https://api.adzuna.com/v1/api/jobs/{country}/search/{page}` with `app_id`, `app_key` | Official API, supports `pl`. **Paid:** a new account gets 25 test calls; ongoing use needs a plan (API Access GBP 8, Pro GBP 30, Commercial GBP 250 per month, as shown in the Adzuna developer portal in December 2026). Each sync uses one call per query and page (default up to 12 queries × 2 pages), so lower `maxPagesPerQuery` and the number of queries, or the sync interval, to fit the plan's limits. Aggregates many Polish boards and employer sites. Descriptions are snippets → use "Paste full description" for important offers. Salary may be `salary_is_predicted` → flagged as estimate and excluded from salary statistics. |
| **Greenhouse** (`greenhouse`) | `https://boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true` | Public Job Board API intended for publishing jobs. Complete listings → used for expiry detection. |
| **Lever** (`lever`) | `https://api.lever.co/v0/postings/{site}?mode=json` (EU: `api.eu.lever.co`) | Public postings API. Complete listings. |
| **RSS / Atom** (`rss`) | Any feed URL you provide | For employers or boards that publish feeds. |
| **E-mail alerts** (`imap_alerts`) | Your own mailbox via IMAP (read-only) | Parses alert e-mails from LinkedIn, Pracuj.pl, No Fluff Jobs, Bulldogjob, Just Join IT; unwraps tracking links. Recommended: a dedicated mailbox or an app password. |
| **URL import** | One-off, user-initiated | SSRF protection (no private IPs), robots.txt check, policy block list, CAPTCHA/login-page detection → asks you to paste the text instead. |

## 5.2a Experimental scrapers (opt-in, personal testing)

Added at the owner's request for low-volume testing. They are **not** official integrations: the portals publish no API and their terms of service likely prohibit automated collection, so the person enabling them accepts that risk (the form requires an explicit checkbox, and sources are badged "experimental").

| Adapter | What it reads (verified on pages saved in a browser, Dec 2026) | Search |
|---|---|---|
| **Pracuj.pl** (`pracuj`) | Next.js page data in `<script id="__NEXT_DATA__">`: `dehydratedState.queries` → `jobOffers` / `positionedJobOffers` (listing) and `jobOffer` (offer: `attributes`, `textSections`, `publicationDetails`). | `https://it.pracuj.pl/praca/{phrase};kw/{city};wp?rd={km}&pn={page}` (or `www.pracuj.pl` for all categories), or search URLs copied from the browser (`searchUrls`). |
| **No Fluff Jobs** (`nofluffjobs`) | Server-rendered HTML (Angular SSR): `a[nfj-postings-item]` with `data-cy` test hooks (listing); `#posting-requirements`, `#posting-tasks`, `#posting-description` … (offer). | `https://nofluffjobs.com/pl/?criteria=jobPosition%3D'{phrase}'`, or search URLs copied from the browser (`searchUrls`) to keep your own filters. |

Guard rails (`src/server/integrations/scrape.ts`): robots.txt is checked before every page; at least 5 s between requests to the same host; no login, no cookies; a CAPTCHA, browser-check or 401/403 page **stops the run** with a non-retryable error, which pauses the source (nothing is bypassed). Defaults: up to 3 queries, 1 listing page each, plus the full offer page for at most 15 offers not seen before; one run per day. The page structures are undocumented and can change at any time: a run that parses nothing reports a warning. Not tested against the live sites from the development environment (no access); tested on saved pages (`tests/fixtures/html`, trimmed). No Fluff Jobs listings may show only part of long sections ("pokaż wszystko") in server-rendered HTML.

## 5.2b LinkedIn search through JobSpy (opt-in, experimental)

Added at the owner's request: LinkedIn offers matched to the profile, using the best-rated open-source solution.

**Choice (GitHub, 22 December 2026).** [JobSpy](https://github.com/speedyapply/JobSpy): about 5,100 stars, MIT, release 1.5.0 from November 2026, no LinkedIn account needed. Rejected: `PaulMcInnis/JobFunnel` (2,200 stars, archived), `spinlud/py-linkedin-jobs-scraper` (500 stars, maintained, but drives a full Chrome browser) and AI "job matching" bots (few stars; CIP already scores offers itself).

**How it works.** `adapters/linkedin.ts` starts `scripts/jobspy/linkedin_search.py` (JSON in, JSON out), which uses JobSpy to search the pages LinkedIn shows without signing in. Search phrases come from desired roles and active career paths (`useDiscoveryQueries`), plus any `queries`. Only offers not seen before are opened, and only offers with a full description are ingested; the usual classification and scoring against the profile follow. Offers above `maxDetailsPerRun` wait for the next run.

**Limits and risk.** LinkedIn's User Agreement and robots.txt prohibit automated access. JobSpy does not check robots.txt and sends a browser User-Agent, so unlike § 5.2a this source does **not** honour robots.txt; the form says so and requires the risk checkbox. No account, cookies or proxies are used, so the owner's LinkedIn account is not involved; the IP address can be rate-limited. 15 s between result pages and at least 5 s between offers: on 22 December 2026 a run at 5–6 s got a 429 on the 5th result page, while 12 pages at 15 s did not (one run each). HTTP 403/429/999 or a sign-in redirect stops the run, keeping what was already read; only a 429 during the search is followed by a 90 s pause and then by reading the offers already found (a second block ends the run). A run stops by itself after about 11 minutes. JobSpy's own description fetching has no pause and continues after a block (its open issue of 19 December 2026), so the script opens the offers itself. A default run takes up to about 8 minutes. Changed defaults apply to newly added sources; an existing source keeps its saved settings.

| Setting | Default | Meaning |
|---|---|---|
| `locations` | `["Poland"]` | Up to 3 places: country, region or city |
| `distanceMiles` | – | Radius around a city |
| `maxDaysOld` | 14 | Age of offers |
| `maxQueries` / `resultsPerQuery` | 4 / 30 | Phrases per run / results per phrase and place |
| `maxDetailsPerRun` | 30 | New offers opened per run |

JobSpy is pinned in `scripts/jobspy/requirements.in`; to upgrade, change the version and run `uv pip compile requirements.in --python-version 3.11 --generate-hashes -o requirements.txt` there. The script calls JobSpy's internal `_fetch_details`, so check it after an upgrade.

## 5.2c Pracuj.pl browser import (recommended for Pracuj.pl)

A bookmark ("Dodaj do CIP", on the Sources page) that the user clicks on a Pracuj.pl page they have open. It reads only that page, so nothing is crawled and no protection is involved.

- **Search results page** → every offer on it (about 50–70), as summaries: Pracuj.pl's requirements summary, description excerpts, technologies, salary, location.
- **Offer page** → the full text. It updates the same offer (same Pracuj.pl id) and queues a new analysis. A later results page never overwrites the full text.

How it works (`src/lib/pracuj-bookmarklet.ts`): the bookmark re-reads the current address, takes the offer data from `__NEXT_DATA__`, and opens `/import/pracuj` with the data gzipped in the URL fragment. A fragment never leaves the browser; `postMessage` is not possible because Pracuj.pl sends `Cross-Origin-Opener-Policy: same-origin`. The portal page shows what was captured and saves it only after **Import** (`POST /jobs/import`, mode `pracuj_page`). The bookmark contains the portal's address, so drag it again after changing the port.

GitHub projects reviewed in December 2026 (e.g. DEENUU1/job-scraper, Matiyaa/find-a-workinator, qemc/pracuj_scraper) fetch the pages with Selenium, `cloudscraper` or `undetected-chromedriver`. The last two exist to get past Cloudflare's bot check, which CIP does not do, so none was adopted.

## 5.2c LinkedIn through the user's account (opt-in, experimental)

Added at the owner's request after a rate limit (HTTP 429) stopped the account-free search. [linkedin-mcp-server](https://github.com/stickerdaniel/linkedin-mcp-server) (about 4,600 stars, Apache-2.0, pinned to 4.33.0) opens LinkedIn in a real browser signed in to the owner's account. Setup: [13 Running and deploying](13-deployment.md) § 13.5.

**Risk.** LinkedIn's User Agreement prohibits automated access; the server's README says accounts using automated tools can be restricted or banned and gives no guarantee of safety. This is a risk to the owner's account, unlike § 5.2b.

**How it works.** `adapters/linkedin-account.ts` calls two of the server's tools over HTTP: `search_jobs` and `get_job_details`. Its writing tools (messages, invitations, applications, dismissing jobs) are not reachable from the client, `linkedin-mcp-client.ts`. The server returns the visible text of a page, not fields, so title, company, place and description are recognised in that text; the page follows the account's language, so recognition does not depend on English wording. Offers that cannot be read are counted in a warning, the text of the first one is shown on the Sources page, and a run whose first 3 offers all fail stops there. If LinkedIn ignores the location filter, the place is added to the phrase. Postings share the source type `linkedin` with § 5.2b, so an offer read by one is not opened again by the other.

**Limits.** Defaults per run: 3 phrases, 1 result page each, 15 new offers (maximum 5 / 3 / 25), with 20–28 s between requests, and at most about 11 minutes. A rate limit or a sign-in request ends the run and keeps what was read; a restricted account also pauses the source. LinkedIn's personal recommendations are not covered: the server has no tool for them.

**Privacy.** The server's optional remote tools and its update check are switched off in `docker-compose.yml`, no port is published, and requests need a token.

## 5.3 Adapter contract

`src/server/integrations/types.ts` – each adapter declares `type`, `displayName`, `description`, `compliance` (shown in the UI), a Zod `configSchema`, optional `secretsSchema`, `defaultIntervalMinutes`, and `fetch(ctx) → {postings, complete, warnings}`. Adding a source = implement the interface + register it in `registry.ts`.

All HTTP goes through `http.ts`: identifying User-Agent, per-host minimum interval, retries with backoff for 429/5xx, 401/403 treated as permanent (no retry), response size limit.

## 5.4 Sync lifecycle

1. **Manual by default:** the Board's **Fetch new offers** button (`POST /api/v1/sources/run-all`) queues every enabled source; the button shows "in progress" while syncs are queued or running (`GET /api/v1/sources/sync-status`). Only when the user turns on *automatic fetching* (Sources page, `user_settings.auto_sync`) does the worker's scheduler tick enqueue sources whose `next_run_at` is due (`source.sync`, singleton key per source = idempotent).
   Sources run one at a time, the slow LinkedIn ones last, and a source already queued is not queued again. When the worker starts, it closes syncs that a restart interrupted (they are not repeated), and runs older than 20 minutes no longer count as in progress.
2. `runSync` writes a `sync_runs` row, calls the adapter with queries from preferences and career paths, and ingests postings.
3. Ingestion: exact match on (`source_type`, `external_id`) → update; otherwise fingerprint + fuzzy title/company/city similarity (Dice ≥ 0.86, 60-day window) → merge as a new posting of an existing job (duplicate) or link as a repost of an expired job.
4. Complete listings mark missing postings; after 2 missed syncs a job becomes `expired`. A weekly availability check covers incomplete sources.
5. Failures: retryable errors use pg-boss retry with backoff; after 5 consecutive failures or a non-retryable error (bad credentials) the source is paused and an event is logged.
