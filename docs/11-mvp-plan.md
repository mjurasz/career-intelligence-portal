# 11. MVP scope and roadmap

## 11.1 Delivered in this MVP

| Area | Status |
|---|---|
| CV import (PDF, DOCX, TXT, MD), LinkedIn link, duplicate detection | Done |
| Master Career Profile with skill provenance and statuses, manual editing | Done |
| AI profile analysis, CV structuring, career path recommendations | Done (needs API key) |
| Sources: Adzuna API, Greenhouse, Lever, RSS, IMAP alert e-mails, URL / text / .eml import | Done |
| Scheduler, retries, idempotent jobs, auto-pause, sync history | Done |
| Dedup across sources, repost and expiry detection | Done |
| Prefilter → classification → matching → deterministic scoring with explanation | Done |
| Gap analysis in 6 categories, questions with confirm / reject / refine, dedup | Done |
| Kanban board with drag & drop, filters, reject reasons | Done |
| CV tailoring with validator, comparison, per-change accept/reject, manual edits, regenerate section, versions, PDF/DOCX/MD, 2 ATS templates, PL/EN | Done |
| Preference learning with exploration, editable learned weights | Done |
| Dashboard, market insights, AI usage and logs | Done |
| Security: auth, encryption of secrets, redaction, injection guard, export/delete | Done |
| Docker Compose, unit / integration / e2e tests, demo seed | Done |

## 11.2 Known limitations

- Single user per deployment (schema is multi-tenant ready; no sign-up/roles UI).
- No OCR: scanned PDFs without a text layer are rejected with a message.
- Adzuna gives description snippets only; paste the full text for important offers.
- Statistics are only as representative as the configured sources (shown as a caveat).
- No browser extension yet for one-click import from portals.

## 11.3 Next steps

1. **v0.2** – browser extension / bookmarklet that sends the currently viewed offer's text to `/jobs/import` (user-initiated, no scraping); batch analysis via the Message Batches API for nightly runs (≈ 50% cheaper); evaluation set for prompt changes.
2. **v0.3** – cover-letter drafts (same truthfulness validator), interview preparation from gap analysis, calendar of application follow-ups (still no automatic sending).
3. **SaaS** – sign-up and organisations, per-tenant encryption keys, row-level security, usage-based billing using `ai_calls`, background workers per tenant queue, object storage for documents.
