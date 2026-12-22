# 2. Architecture

## 2.1 Decision summary

| Decision | Choice | Why |
|----------|--------|-----|
| Style | **Modular monolith**, two processes (web + worker) from one codebase | One developer, one deploy unit, clear module boundaries without network hops |
| Language | TypeScript end to end | Shared types and Zod schemas between UI, API, worker and AI layer |
| Web | Next.js 16 (App Router), React 19, Tailwind CSS 4, shadcn/ui-style components (Radix primitives) | Server components for fast data views, Route Handlers for the REST API |
| DB | PostgreSQL 16 + Drizzle ORM (SQL migrations in `drizzle/`) | Relational model fits; JSONB for AI outputs; Drizzle is light and has no binary engine |
| Queue / scheduler | **pg-boss** (queues in Postgres) | Retries, backoff, singleton keys, cron, no Redis to operate |
| AI | Anthropic Claude via `@anthropic-ai/sdk` behind an `AiProvider` port | Structured outputs, prompt caching, model tiering; provider swappable |
| Vector search | **Not in MVP** (pgvector optional later) | Single-user corpus is small (hundreds–thousands of offers). Matching is done by the LLM against the structured profile; dedup uses deterministic fingerprints + string similarity. pgvector becomes useful for cross-offer semantic search / clustering at SaaS scale |
| Files | Originals stored as `bytea` in Postgres | No object storage to run; documents are small. S3 adapter is a later swap |
| Auth | Email + password (bcrypt), signed JWT session cookie (`jose`), middleware guard | Single user now; `users` table ready for more |
| Deployment | Docker Compose: `db`, `migrate`, `web`, `worker` (+ optional Caddy for TLS) | Runs on a laptop or a €5–10/month VM |

Rejected alternatives: microservices (operational overhead), Python worker (second language and
duplicated domain model), Redis/BullMQ (extra infra for no gain at this scale), Prisma (binary
engine download, heavier), Claude Agent SDK as runtime (the pipeline is code-orchestrated; an
autonomous agent adds cost and non-determinism without benefit — see §6 of the AI document).

## 2.2 Layering (Clean Architecture)

```
src/
  app/                    # Presentation: Next.js pages (server components) + /api/v1 route handlers
  components/             # UI components (client/server)
  server/
    domain/               # Pure business rules: types, scoring, dedup, gap categories, CV invariants
    application/          # Use cases / services orchestrating domain + ports
    ai/                   # AI layer: provider port, Anthropic adapter, prompts (versioned), modules, guards, budget
    integrations/         # Job source adapters (port + implementations), HTTP client w/ rate limit, robots.txt
    infrastructure/       # DB schema & repositories, crypto, logger, queue (pg-boss), mail, export renderers
  worker/                 # Worker process entry: queue handlers + scheduler tick
  lib/                    # Cross-cutting helpers (i18n, formatting)
```

Dependency rule: `domain` imports nothing from other layers; `application` depends on `domain`
and on *ports* (`AiProvider`, `JobSourceAdapter`, repositories); `infrastructure`, `ai` and
`integrations` implement those ports; `app` and `worker` are composition roots.

## 2.3 Component diagram

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js UI<br/>Board · Profile · CV · Dashboard]
  end
  subgraph Web["web container (Next.js)"]
    API[/REST API /api/v1/]
    SSR[Server components]
    SVC[Application services]
  end
  subgraph Worker["worker container"]
    TICK[Scheduler tick]
    H1[source.sync]
    H2[job.analyze]
    H3[cv.tailor]
    H4[job.availability]
    H5[stats.snapshot / digest]
  end
  subgraph Core["shared modules"]
    DOM[Domain rules]
    AIL[AI layer<br/>AiProvider port]
    INT[Integration layer<br/>JobSourceAdapter port]
  end
  DB[(PostgreSQL<br/>data + pg-boss queues)]
  ANT[Anthropic API]
  SRC[Adzuna API · Greenhouse · Lever · RSS · IMAP mailbox · single URLs]
  SMTP[SMTP server]

  UI --> API & SSR
  API --> SVC
  SSR --> SVC
  SVC --> DOM & AIL & DB
  SVC -- enqueue --> DB
  TICK -- enqueue --> DB
  DB -- jobs --> H1 & H2 & H3 & H4 & H5
  H1 --> INT --> SRC
  H2 & H3 --> AIL --> ANT
  H1 & H2 & H3 & H4 & H5 --> DB
  H5 --> SMTP
```

## 2.4 Data flow (automated pipeline)

```mermaid
sequenceDiagram
  autonumber
  participant T as Scheduler tick (1/min)
  participant Q as pg-boss
  participant S as source.sync
  participant A as Adapter
  participant N as Normaliser + Dedup
  participant J as job.analyze
  participant AI as AI layer
  participant DB as Postgres
  T->>DB: sources where next_run_at <= now
  T->>Q: send source.sync (singletonKey = sourceId)
  Q->>S: deliver
  S->>A: fetch(config, since)
  A-->>S: RawPosting[] (rate limited, robots-aware)
  S->>N: normalise → NormalizedJob
  N->>DB: upsert job_postings (source, external_id)
  N->>DB: match fingerprint / similarity → existing job or new job (status NEW)
  S->>DB: sync_runs row (counts, errors) · mark unseen postings
  S->>Q: job.analyze for new/changed jobs only if auto-analysis is on; otherwise they wait for "Analyse selected/all"
  Q->>J: deliver
  J->>J: deterministic prefilter (exclusions, hard constraints)
  J->>AI: Job Classification (cheap model, cached)
  J->>AI: Job Matching + Gap Analysis (structured output)
  AI-->>J: requirement assessments (validated with Zod)
  J->>J: compute scores in code (transparent formula)
  J->>DB: job_analyses, gap_questions, status → PENDING_REVIEW
  J->>Q: notify if overall ≥ threshold
```

User-driven flow: drag card to **ACCEPTED** → `PATCH /api/v1/jobs/:id` → `cv.tailor` queued →
CV Tailoring Engine proposes *change operations* → invariant validator drops unsafe ones →
`cv_versions` row (status `draft`) → user reviews diff, accepts/rejects, edits, exports.

## 2.5 Module responsibilities

| Module | Responsibility | Key files |
|--------|----------------|-----------|
| Profile | Document import, text extraction, profile analysis, skill ledger with provenance | `application/profile-service.ts`, `infrastructure/text-extraction.ts` |
| Sources | Adapter registry, source CRUD, sync runs, scheduling | `integrations/*`, `application/source-service.ts` |
| Jobs | Normalisation, dedup, board state, availability, repost detection | `domain/dedup.ts`, `application/job-service.ts` |
| Matching | Prefilter, classification, matching, scoring, gap questions | `application/matching-service.ts`, `domain/scoring.ts` |
| CV | Tailoring, invariants, versions, diff, export | `application/cv-service.ts`, `domain/cv.ts`, `infrastructure/export/*` |
| Learning | Preference learning from feedback, exploration | `application/preference-service.ts`, `domain/learning.ts` |
| Insights | Aggregations, snapshots, trends | `application/insights-service.ts` |
| Platform | Auth, settings, AI budget, logs, notifications, GDPR export/delete | `application/*`, `infrastructure/*` |

## 2.6 Cross-cutting concerns

* **Idempotency** – unique `(source_id, external_id)` on postings; `job.analyze` keyed by
  job id + content hash + profile version; `cv.tailor` keyed by job id; re-running a sync never
  duplicates jobs.
* **Retries** – pg-boss `retryLimit` + `retryBackoff`; adapters classify errors as
  retryable (network, 429, 5xx) or permanent (401/403/config). A source is auto-paused after
  N consecutive failures and shown as degraded in the UI.
* **Rate limiting** – per-adapter minimum interval between HTTP requests and per-run request
  cap; AI concurrency limit; budget guard before every AI call.
* **Logging** – pino JSON logs + `system_events` table for the UI. A redaction layer removes
  e-mails, phone numbers, tokens and keys; CV and job texts are never logged.
* **Observability** – AI usage table (tokens, cost, latency per module/model), sync history,
  queue state on the Logs page.

## 2.7 SaaS evolution path

`user_id` on every table, services receive a `userId` context, secrets encrypted per row.
To go multi-tenant: add sign-up + e-mail verification, row-level security policies, per-tenant
budgets, object storage for documents, and move the worker to horizontal replicas (pg-boss
supports multiple workers out of the box).
