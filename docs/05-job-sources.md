# 5. Job sources: verification and integration design

Rule followed: **no integration is assumed to exist unless documentation confirms it; no CAPTCHA, login wall or rate-limit protection is bypassed; no scraping of portals that do not offer an API.** Status verified in December 2026.

## 5.1 Portals named in the requirements

| Portal | Official public API? | Finding | What CIP does instead |
|---|---|---|---|
| **Pracuj.pl** | No | No public job-search API or developer programme. Employer-side integrations exist only for posting offers (partners). The site may serve anti-bot protection to non-browser clients. | **Browser import** (§ 5.2b), Pracuj.pl job-alert e-mails (IMAP adapter or `.eml` upload), single-offer import by URL (only if robots.txt allows; full text read from the page data because the JSON-LD has `description: null`), pasted text. Optional **experimental scraper** (§ 5.2a). |
| **No Fluff Jobs** | No | No documented public API or RSS. Only unofficial community scrapers exist. | Alert e-mails, URL import, pasted text. Optional **experimental scraper** (§ 5.2a). |
| **Bulldogjob** | No | No documented public API; a public RSS feed could not be confirmed. | Alert e-mails, URL import, pasted text. If Bulldogjob (or any board) offers an RSS feed you are subscribed to, the generic RSS adapter can read it. |
| **LinkedIn Jobs** | No (partner-only) | Job APIs are limited to approved Talent Solutions partners; the site requires login and the User Agreement prohibits automated access. `linkedin.com` is on CIP's policy block list for URL fetching. | LinkedIn job-alert e-mails (IMAP / `.eml`), pasted text. The LinkedIn profile link is stored only; use LinkedIn's "Save to PDF" export as a document. |

## 5.2 Implemented, documented sources

| Adapter | Documentation | Notes |
|---|---|---|
| **Jooble** (`jooble`) | Jooble API page (`jooble.org/api/about`, per-country domains) and "REST API documentation" in Jooble's help centre – `POST https://{host}/api/{key}` with `{keywords, location, page, ResultOnPage, radius}` | Official API. Free plan: 100 requests per day per key; one key per country domain (register on the Polish domain and set `apiHost`, default `pl.jooble.org`). Descriptions are snippets. Default config: up to 6 queries × 1 page every 12 h ≈ 12 requests/day. The Polish host was not tested against the live service; if the key is rejected, check `apiHost` matches the domain where the key was issued. |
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

## 5.2b Pracuj.pl browser import (recommended for Pracuj.pl)

A bookmark ("Dodaj do CIP", on the Sources page) that the user clicks on a Pracuj.pl page they have open. It reads only that page, so nothing is crawled and no protection is involved.

- **Search results page** → every offer on it (about 50–70), as summaries: Pracuj.pl's requirements summary, description excerpts, technologies, salary, location.
- **Offer page** → the full text. It updates the same offer (same Pracuj.pl id) and queues a new analysis. A later results page never overwrites the full text.

How it works (`src/lib/pracuj-bookmarklet.ts`): the bookmark re-reads the current address, takes the offer data from `__NEXT_DATA__`, and opens `/import/pracuj` with the data gzipped in the URL fragment. A fragment never leaves the browser; `postMessage` is not possible because Pracuj.pl sends `Cross-Origin-Opener-Policy: same-origin`. The portal page shows what was captured and saves it only after **Import** (`POST /jobs/import`, mode `pracuj_page`). The bookmark contains the portal's address, so drag it again after changing the port.

GitHub projects reviewed in December 2026 (e.g. DEENUU1/job-scraper, Matiyaa/find-a-workinator, qemc/pracuj_scraper) fetch the pages with Selenium, `cloudscraper` or `undetected-chromedriver`. The last two exist to get past Cloudflare's bot check, which CIP does not do, so none was adopted.

## 5.3 Adapter contract

`src/server/integrations/types.ts` – each adapter declares `type`, `displayName`, `description`, `compliance` (shown in the UI), a Zod `configSchema`, optional `secretsSchema`, `defaultIntervalMinutes`, and `fetch(ctx) → {postings, complete, warnings}`. Adding a source = implement the interface + register it in `registry.ts`.

All HTTP goes through `http.ts`: identifying User-Agent, per-host minimum interval, retries with backoff for 429/5xx, 401/403 treated as permanent (no retry), response size limit.

## 5.4 Sync lifecycle

1. **Manual by default:** the Board's **Fetch new offers** button (`POST /api/v1/sources/run-all`) queues every enabled source; the button shows "in progress" while syncs are queued or running (`GET /api/v1/sources/sync-status`). Only when the user turns on *automatic fetching* (Sources page, `user_settings.auto_sync`) does the worker's scheduler tick enqueue sources whose `next_run_at` is due (`source.sync`, singleton key per source = idempotent).
2. `runSync` writes a `sync_runs` row, calls the adapter with queries from preferences and career paths, and ingests postings.
3. Ingestion: exact match on (`source_type`, `external_id`) → update; otherwise fingerprint + fuzzy title/company/city similarity (Dice ≥ 0.86, 60-day window) → merge as a new posting of an existing job (duplicate) or link as a repost of an expired job.
4. Complete listings mark missing postings; after 2 missed syncs a job becomes `expired`. A weekly availability check covers incomplete sources.
5. Failures: retryable errors use pg-boss retry with backoff; after 5 consecutive failures or a non-retryable error (bad credentials) the source is paused and an event is logged.
