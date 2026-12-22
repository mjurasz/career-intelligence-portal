# 4. REST API

All endpoints are under `/api/v1`, return JSON and require the `cip_session` cookie (HttpOnly, SameSite=Lax, HS256-signed, 7 days) except `auth/login` and `health`.
Mutating requests (non-GET) must be same-origin (Origin header check). Bodies are validated with Zod; validation errors return `422 {error, issues[]}`.

| Method | Path | Description |
|---|---|---|
| POST | `/auth/login` | `{email, password}` → sets cookie. Rate-limited per IP+email (brute-force protection). |
| POST | `/auth/logout` | Clears the session. |
| GET | `/health` | Liveness + DB check (no auth). |
| GET / POST | `/documents` | List / upload (`multipart`, field `files`, PDF/DOCX/TXT/MD, ≤ 8 MB, magic-byte checked). |
| GET / PATCH / DELETE | `/documents/{id}` | Download original / set as primary / delete. |
| GET / PATCH | `/profile` | Master Career Profile (profile, entries, skills, career paths) / edit header fields. |
| POST | `/profile/analyze` | Queue AI profile analysis (409 if no API key). |
| PUT | `/profile/linkedin` | Store LinkedIn profile URL (link only, nothing is fetched). |
| POST | `/skills` | Add a skill (manual, confirmed by default). |
| PATCH / DELETE | `/skills/{id}` | Change status (confirm / reject …) / delete. |
| POST | `/entries`, PUT / DELETE `/entries/{id}` | Career entries. Editing turns an entry into a manual one. |
| DELETE | `/career-paths/{id}` | Dismiss a recommended path. |
| GET | `/jobs?q=&minScore=&workModel=&source=&sort=` | Board list (sort: score, detected, published, salary, manual). |
| GET / PATCH / DELETE | `/jobs/{id}` | Detail (postings, analysis, questions, CV versions, feedback) / move `{status, position?, reasonCode?, note?}` / delete. Moving to `accepted` queues CV tailoring; to `rejected` records feedback. |
| POST | `/jobs/{id}/analyze` | Force re-analysis (bypasses the prefilter). |
| PUT | `/jobs/{id}/description` | Replace the description (e.g. paste the full text when a source only gives a snippet). |
| POST | `/jobs/{id}/cv` | Queue CV tailoring. |
| POST | `/jobs/import` | `{mode:"url", url}` · `{mode:"text", title, companyName?, url?, location?, text}` · `{mode:"pracuj_page", url, data}` (browser import) · multipart `.eml` alert e-mail. |
| GET | `/questions?status=all` | Open (or all) gap questions. |
| POST | `/questions/{id}` | `{action: confirm|reject|refine|skip, answer?}` – updates the skill ledger. |
| GET / PATCH | `/cv/{id}` | Version + rendered CV / `{action:"status", changeId|"all", status}` · `{action:"edit", op, sectionId, itemId, bulletId, text}` · `{action:"template", template}`. |
| POST | `/cv/{id}/regenerate` | `{sectionId|null}` → new version (whole CV or one section). |
| POST | `/cv/{id}/snapshot` | `{status: draft|final}` → copy as a new version (also used to restore an old version). |
| GET | `/cv/{id}/export?format=pdf|docx|md&which=optimized|original&inline=1` | File export. |
| GET / POST | `/sources` | List sources + adapters + portal status / create `{type, name, config, secrets?, intervalMinutes?}`. |
| PATCH / DELETE | `/sources/{id}` | Update (secrets omitted = unchanged) / delete. |
| POST | `/sources/{id}/run` | Run now (manual trigger). |
| GET | `/sources/{id}/runs` | Sync history. |
| GET / PUT | `/preferences` | Explicit + learned preferences / save explicit. |
| POST | `/preferences/insights` | AI summary of decision history (suggestions only, never auto-applied). |
| PATCH / DELETE | `/learned-preferences/{id}` | `{weight?, locked?}` / delete. |
| GET / PUT | `/settings/ai` | Models per module, effort, max tokens, budgets, concurrency, redaction. |
| PUT | `/settings/notifications` | E-mail, high-match alerts, digest. |
| PATCH | `/account`, POST `/account/password` | Display name / password change. |
| GET | `/usage`, `/insights`, `/logs` | AI usage, market aggregates, system events. |
| GET | `/me/export` | Full data export (JSON, GDPR art. 20). |
| DELETE | `/me` | `{scope: career|account, confirm:"DELETE"}` (GDPR art. 17). |

Error format: `{ "error": "message" }` with 400 (bad input), 401, 403 (cross-origin), 404, 409 (AI not configured / budget exceeded), 422, 502 (AI provider error).
