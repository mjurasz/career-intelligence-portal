# Career Intelligence Portal (CIP)

A self-hosted, single-user career assistant. It builds a **Master Career Profile** from your CVs, monitors job offers from compliant sources, analyses each offer against your profile with transparent scores, finds real vs. documentation gaps, asks you targeted questions, and tailors your CV per offer **without inventing anything**. You decide on every offer and every CV change; nothing is ever sent to an employer automatically.

> Status: MVP. Polish and English UI. Designed as a modular monolith that can grow into a multi-tenant SaaS.

## What it does

- **Profile** – upload PDF/DOCX/TXT/MD CVs; AI extracts experience, skills (with status *confirmed / from documents / inferred / unconfirmed / not possessed* and the evidence), transferable skills and career paths. Everything is editable.
- **Job discovery** – Jooble official API (free plan), Adzuna official API (optional, paid plan), Greenhouse and Lever public job-board APIs, RSS feeds, your job-alert e-mails via IMAP (LinkedIn, Pracuj.pl, No Fluff Jobs, Bulldogjob, Just Join IT), plus one-off import by URL, pasted text or `.eml`. Deduplication across sources, repost and expiry detection.
- **Analysis** – free deterministic prefilter → cheap classification → detailed matching. The model classifies each requirement (fully / partially / transferable / missing in CV / confirmation required / actual gap); a versioned formula computes Technical, Experience, Seniority, Business, Preferences and Overall scores plus Confidence. Unknown data is never treated as a missing skill.
- **Board** – Kanban (New → Pending review → Accepted → Applied / Rejected) with drag & drop; the **Applied** column keeps the full ad text (fetched politely or pasted) and the CV version that was sent; rejecting asks for a reason that feeds preference learning (with a built-in exploration share).
- **CV tailoring** – change operations with justifications, validated against your verified facts (no new numbers, no unconfirmed skills, no title or date changes), side-by-side diff, per-change accept/reject, manual edits, version history, ATS templates, PDF/DOCX/Markdown export, PL/EN.
- **Insights** – dashboard, skills in demand, salary quartiles of the monitored sample, rejection reasons, AI cost monitoring, logs.

### About the portals in the brief

Pracuj.pl, No Fluff Jobs, Bulldogjob and LinkedIn Jobs **do not offer a public job-search API** (verified December 2026, see [docs/05-job-sources.md](docs/05-job-sources.md)). For Pracuj.pl, a bookmark button imports the results page or offer you have open in your browser. By default CIP also reads the alert e-mails you subscribe to and lets you import single offers by link or text. For personal testing you can enable **experimental, opt-in scrapers for Pracuj.pl and No Fluff Jobs** (robots.txt, ≥5 s between requests, stop on CAPTCHA) and an **experimental LinkedIn search** built on [JobSpy](https://github.com/speedyapply/JobSpy) (no LinkedIn account, ≥5 s between requests, stops when blocked). LinkedIn can also be read through your own account with [linkedin-mcp-server](https://github.com/stickerdaniel/linkedin-mcp-server), which can get that account banned. Their terms prohibit or likely prohibit this, so it is at your own risk. Protections are never bypassed.

## Quick start

```bash
npm ci
cp .env.example .env            # DATABASE_URL, and ANTHROPIC_API_KEY for AI features
npm run db:migrate
npm run user:create -- --email you@example.com
npm run dev                     # http://localhost:3000
npm run worker                  # second terminal: scheduler and background jobs
```

Or with Docker: `docker compose up -d --build` – see [docs/13-deployment.md](docs/13-deployment.md).

Try it without your own data: `npm run db:seed -- --email demo@example.com` creates a separate account with fictional data, labelled **DEMO DATA** everywhere.

### AI and costs

CIP uses Anthropic Claude through the **Claude API**. You need an API key from the Claude Console (console.anthropic.com) in `ANTHROPIC_API_KEY`; a claude.ai subscription does not include API access. Without a key the app still works for imports, the board and manual editing, and AI steps show as skipped.

Features that cost money (per token): profile analysis, offer classification and matching, CV tailoring, career recommendations, preference insights. A typical month for one active job seeker is estimated at **$14–17** ([docs/10-costs.md](docs/10-costs.md)); default limits are $25/month and $3/day, configurable on the AI page, with every call's cost logged. Contact data is stripped before anything is sent to the model.

## Tests

```bash
npm test                                                                           # 50 unit tests
DATABASE_URL=postgres://cip:cip@localhost:5432/cip_test npm run test:integration   # 10 pipeline tests
npm run build && npm run test:e2e                                                  # 6 Playwright tests
```

## Documentation

| | |
|---|---|
| [01 Requirements](docs/01-requirements.md) | [08 Prompt design](docs/08-prompts.md) |
| [02 Architecture](docs/02-architecture.md) | [09 UI design](docs/09-ui.md) |
| [03 Data model](docs/03-data-model.md) | [10 Cost analysis](docs/10-costs.md) |
| [04 REST API](docs/04-api.md) | [11 MVP scope and roadmap](docs/11-mvp-plan.md) |
| [05 Job sources](docs/05-job-sources.md) | [12 Security and privacy](docs/12-security-privacy.md) |
| [06 AI architecture](docs/06-ai-architecture.md) | [13 Running and deploying](docs/13-deployment.md) |
| [07 Scoring model](docs/07-scoring.md) | |

## Tech stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · PostgreSQL 16 + Drizzle ORM · pg-boss (queues and scheduling) · Anthropic TypeScript SDK with structured outputs · pdfkit / docx · Vitest · Playwright.
