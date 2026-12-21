# 3. Data model

PostgreSQL 16, managed with Drizzle ORM. Source of truth: `src/server/infrastructure/db/schema.ts`; migrations in `drizzle/`.
Every user-owned table has `user_id` (cascade delete), which is the tenant key for a later SaaS version.

## 3.1 Entity overview

```mermaid
erDiagram
  users ||--|| user_settings : has
  users ||--o{ documents : uploads
  users ||--|| career_profiles : has
  users ||--o{ profile_entries : has
  users ||--o{ skills : has
  users ||--o{ career_paths : has
  users ||--|| search_preferences : has
  users ||--o{ learned_preferences : has
  users ||--o{ job_sources : configures
  job_sources ||--o{ sync_runs : logs
  users ||--o{ jobs : sees
  jobs ||--o{ job_postings : "seen as (dedup)"
  jobs ||--o{ job_analyses : "analysed by"
  jobs ||--o{ gap_questions : raises
  jobs ||--o{ cv_versions : "tailored CVs"
  jobs ||--o{ job_feedback : "accept/reject"
  documents ||--o{ profile_entries : "source of"
  users ||--o{ ai_calls : "usage log"
  users ||--o{ notifications : receives
  users ||--o{ market_snapshots : "daily stats"
```

## 3.2 Tables

| Table | Purpose | Key columns / notes |
|---|---|---|
| `users` | Account | email (unique), bcrypt `password_hash`, locale |
| `user_settings` | AI and notification settings | `ai` jsonb (models, budgets, limits), `notifications` jsonb |
| `documents` | Uploaded CVs / exports | `original` bytea (**immutable original**), `extracted_text`, `content_hash` (unique per user, prevents duplicates), `is_primary`, `is_demo` |
| `career_profiles` | Master Career Profile header | headline, summary, seniority, industries, transferable skills, `version` (bumped on every material change; part of AI cache keys), `analysis_state` |
| `profile_entries` | Experience, education, certifications, languages, projects | `data` jsonb; `source_document_id` null = manual entry (never overwritten by re-analysis) |
| `skills` | Skill ledger with provenance | unique (`user_id`, `normalized_key`); `status` confirmed / document / inferred / unconfirmed / rejected; `source` document / user_answer / ai_inference / manual; `evidence`, `confidence` |
| `career_paths` | AI-recommended paths | fit score, rationale, search keywords (feed discovery), stretch flag, dismissable |
| `search_preferences` | Explicit preferences | `data` jsonb (`SearchPreferences`) |
| `learned_preferences` | Learned weights | dimension + value, weight −1..1, evidence count, `locked`, source learned/manual |
| `job_feedback` | Accept / reject decisions | reason code + note (feeds learning) |
| `job_sources` | Configured adapters | `config` jsonb, `secrets_encrypted` (AES-256-GCM envelope, never returned by the API), schedule, failure counters |
| `sync_runs` | Sync history per source | trigger, status, counts (fetched/new/updated/duplicates/expired), errors |
| `jobs` | Canonical, deduplicated offer | `fingerprint`, `content_hash`, status (board column), `board_position`, `analysis_status`, `cv_status`, scores, `open_questions`, `availability` (active/expired/reposted/unknown), `repost_of_job_id`, `is_exploration`, `is_demo` |
| `job_postings` | Every sighting of an offer in a source | unique (`user_id`, `source_type`, `external_id`), first/last seen, `missed_syncs` (expiry detection) |
| `job_analyses` | AI analysis + deterministic scores | requirements (classified), facts, dimension scores, explanation, prompt version, model, profile version |
| `gap_questions` | Follow-up questions | `skill_key` for dedup across offers; status open/confirmed/rejected/refined/skipped |
| `cv_versions` | Tailored CVs | `base` jsonb (structured original, immutable), `changes` jsonb (each with status + justification), `rejected_by_validator`, template, status draft/final/superseded; `job_id` null = master structured CV |
| `ai_calls` | Token and cost accounting | module, prompt version, model, tokens (incl. cache read/write), cost, latency, status |
| `ai_cache` | Response cache | key = hash(prompt id+version, model, inputs) |
| `system_events` | Sanitised operational log | level, component, event, message, context (redacted) |
| `market_snapshots` | Daily aggregates for trends | unique (`user_id`, `day`) |
| `notifications` | In-app notifications | kind, title, link, read flag |

## 3.3 Invariants

- The original CV (`documents.original`, `cv_versions.base`) is never modified; tailoring is a list of change operations applied at render time.
- Re-analysis of documents merges into the skill ledger but never downgrades a skill that the user confirmed, rejected or entered manually.
- A requirement whose status is unknown is stored as `confirmation_required` and excluded from scores (it lowers confidence instead).
- `pg-boss` stores its queues in the separate `pgboss` schema.
