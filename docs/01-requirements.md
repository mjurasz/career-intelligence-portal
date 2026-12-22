# 1. Requirements Analysis

Status: MVP baseline · Owner: CIP · Language of record: English

## 1.1 Product goal

Career Intelligence Portal (CIP) is a single-user (SaaS-ready) personal career assistant that
monitors the job market, assesses each offer against the user's **whole** career history
(not only the latest title), explains the assessment, identifies CV documentation gaps vs real
skill gaps, and produces a job-specific, truthful, ATS-friendly CV. It never applies on the
user's behalf.

## 1.2 Functional requirements

| ID | Area | Requirement | MVP |
|----|------|-------------|-----|
| FR-01 | CV import | Upload one or more PDF, DOCX, TXT, Markdown documents; store originals immutably | ✅ |
| FR-02 | CV import | Accept a LinkedIn profile URL as a reference; import the LinkedIn "Save to PDF" / data export file (no scraping) | ✅ |
| FR-03 | Profile | AI builds a structured **Master Career Profile**: employment, responsibilities, projects, achievements, technologies, technical/business/management skills, industries, education, certificates, languages, transferable skills | ✅ |
| FR-04 | Profile | Every skill carries a **status** (confirmed / document / inferred / unconfirmed / rejected) and a **source** (document, user answer, AI inference, manual) | ✅ |
| FR-05 | Profile | Profile is editable; confirmed answers from gap analysis update it automatically | ✅ |
| FR-06 | Career paths | AI proposes potential career paths from real experience, including titles never held | ✅ |
| FR-07 | Sources | Adapter-based integration layer; per-source config, schedule, error handling, sync history | ✅ |
| FR-08 | Sources | Verified sources only; no CAPTCHA bypass, no ToS violation; documented alternatives for portals without an API | ✅ |
| FR-09 | Sources | Automatic (scheduled) and manual runs | ✅ |
| FR-10 | Ingestion | Normalisation, deduplication across sources, expiry and repost detection | ✅ |
| FR-11 | Analysis | AI analysis of every offer: must/nice requirements, technical, business, industry, seniority, responsibility, growth, transferable skills, salary, location, work model, contract, languages | ✅ |
| FR-12 | Scoring | Transparent 0–100 scores: Technical, Experience, Seniority, Business & Industry, Employment Preferences, Overall + Assessment Confidence | ✅ |
| FR-13 | Scoring | Missing information is never scored as missing competence; over-qualification / career-regression flags | ✅ |
| FR-14 | Kanban | Columns NEW → PENDING REVIEW → ACCEPTED → APPLIED / REJECTED, drag & drop, rich cards. APPLIED freezes the full ad text and records the CV version sent | ✅ |
| FR-15 | Kanban | Accept triggers CV tailoring; reject captures a reason used for learning | ✅ |
| FR-16 | Gap analysis | Six categories (Fully, Partially, Transferable, Missing in CV, Confirmation Required, Actual Gap) with evidence | ✅ |
| FR-17 | Gap analysis | Targeted follow-up questions; confirm / reject / refine; never re-ask answered questions unless materially different | ✅ |
| FR-18 | CV tailoring | Job-specific CV: summary, emphasis, ordering, terminology, ATS; strict truthfulness invariants (no invented experience/skills/numbers, titles and dates unchanged, original untouched) | ✅ |
| FR-19 | CV tailoring | PL and EN; language follows the ad or the user's preference | ✅ |
| FR-20 | CV compare | Original vs optimized vs changes & justification; per-change accept/reject, manual edit, regenerate section | ✅ |
| FR-21 | CV export | PDF, DOCX, Markdown; preview; version history and restore | ✅ |
| FR-22 | Learning | Learn from accepts, rejects, reasons; keep exploration; learned preferences viewable and editable | ✅ |
| FR-23 | Dashboard | New offers, score distribution, offers by source, top skills, top real gaps vs CV gaps, salary stats, promising categories, trends, alternative paths; explicit sample caveat | ✅ |
| FR-24 | Automation | Scheduler: fetch → normalise → dedupe → filter → analyse → update board → availability check → stats; runs without UI | ✅ |
| FR-25 | Notifications | Optional e-mail for offers above threshold; daily/weekly digest | ✅ (SMTP) |
| FR-26 | Privacy | Data export and full deletion (GDPR Art. 15, 17, 20) | ✅ |
| FR-27 | UI | Views: Dashboard, Board, Job details, Matching, Gap analysis, Profile, CV editor, CV comparison, Career intelligence, Sources, Preferences, AI configuration, Logs, Settings; PL/EN; dark/light | ✅ |

## 1.3 Non-functional requirements

| ID | Category | Requirement |
|----|----------|-------------|
| NFR-01 | Maintainability | One developer can run and evolve it: modular monolith, one language (TypeScript), one database (PostgreSQL), no Redis/Kafka |
| NFR-02 | Extensibility | New job source = one adapter class + registry entry; new LLM provider = one `AiProvider` implementation |
| NFR-03 | Reliability | Jobs are idempotent (unique keys, singleton queue keys), retried with exponential backoff, failures recorded per source run |
| NFR-04 | Cost | Prefilter before LLM, response cache, content-hash dedup, model tiering, prompt caching, daily/monthly USD budget hard stop, token accounting per call |
| NFR-05 | Security | Auth on every route, httpOnly signed session, AES-256-GCM for stored secrets, TLS in transit (reverse proxy), no secrets/PII in logs |
| NFR-06 | Privacy | Data minimisation: contact data stripped before AI calls; data residency is the user's own host; export & delete |
| NFR-07 | AI trust | Versioned prompts, schema-validated outputs (Zod + structured outputs), deterministic score computation in code, invariant checks on generated CVs, prompt-injection containment |
| NFR-08 | Performance | Board with 1 000+ jobs renders < 1 s server side; analysis throughput limited by configurable concurrency |
| NFR-09 | Portability | Docker Compose for local and single-VM deployment |
| NFR-10 | i18n | UI and generated CVs in Polish and English |
| NFR-11 | SaaS readiness | Every domain row carries `user_id`; no global singletons in business logic |

## 1.4 Explicit non-goals (MVP)

* Automatic job applications (forbidden by requirement).
* Scraping of portals whose terms prohibit automated access, other than the opt-in experimental sources the owner asked for (Pracuj.pl, No Fluff Jobs, LinkedIn; see docs/05 § 5.2a and § 5.2b).
* Billing, subscriptions, multi-tenant admin.
* Pixel-perfect reproduction of arbitrary original CV layouts (see §8 of the architecture doc).

## 1.5 Acceptance criteria mapping

| # | Criterion | How it is met |
|---|-----------|---------------|
| 1 | Import CV | `Profile → Documents` upload (PDF/DOCX/TXT/MD) |
| 2 | Master Career Profile | "Analyse documents" runs Career Profile Analyzer; editable profile page |
| 3 | Preferences | `Search Preferences` page |
| 4 | Real offers from ≥1 verified source | Adzuna API (official, PL supported), Greenhouse & Lever public job-board APIs, RSS, e-mail alerts (IMAP), URL import |
| 5 | Matching | `job.analyze` queue started by the user ("Analyse selected" / "Analyse all", moving a card to Pending review); automatic after each sync only when "automatic AI analysis" is on (off by default) |
| 6 | Kanban | `/board` with drag & drop |
| 7 | Gap analysis | Job details → Gap Analysis tab |
| 8 | Remember confirmed facts | Answers write `skills` rows with `status=confirmed`, `source=user_answer` |
| 9 | Generate CV | Moving a card to ACCEPTED enqueues `cv.tailor` |
| 10 | Compare CV | `/cv/[id]` comparison view with per-change controls |
| 11 | Export | PDF / DOCX / Markdown download |
| 12 | Unattended monitoring | `worker` container with scheduler tick; runs independently of the browser |
