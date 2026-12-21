# 10. Cost analysis

All figures are **estimates** for planning, based on Claude API list prices (December 2026, per million tokens): Opus 5.5 $4 in / $20 out, Sonnet 5.5 $2 / $10, Haiku 5.5 $0.10 / $0.50; cache reads are much cheaper than fresh input. Actual cost is measured per call and shown on the AI configuration page – use those numbers once you have a few days of data.

## 10.1 Per-operation estimates

| Operation | Model | Assumed tokens (in / out) | Est. cost |
|---|---|---|---|
| Classify one offer | Haiku 5.5 | 2 000 / 300 | ≈ $0.0004 |
| Match + gap analysis of one offer | Sonnet 5.5 | 7 000 (≈ 4 000 cached profile) / 3 000 | ≈ $0.035–0.045 |
| Tailor one CV | Opus 5.5 | 10 000 / 8 000 | ≈ $0.20 |
| Analyse the profile (2–3 documents) | Opus 5.5 | 15 000 / 10 000 | ≈ $0.26 |
| Career recommendations | Opus 5.5 | 4 000 / 3 000 | ≈ $0.08 |
| Preference insights | Haiku 5.5 | 3 000 / 800 | ≈ $0.001 |

Output tokens include the model's reasoning, which is why outputs dominate the cost.

## 10.2 Monthly scenario (one active job seeker)

| Step | Volume | Cost |
|---|---|---|
| Offers fetched (after cross-source dedup) | 1 500 | $0 |
| Pass deterministic prefilter (~60%) | 900 classified | ≈ $0.36 |
| Pass relevance threshold (~35%) | 315 matched | ≈ $11–14 |
| CVs tailored | 8 (+ 4 section regenerations) | ≈ $2 |
| Profile re-analyses | 2 | ≈ $0.55 |
| **Total** | | **≈ $14–17 / month** |

Default budgets: $25 / month and $3 / day; when reached, new offers are marked "skipped (budget)" instead of being analysed, and nothing else breaks. Infrastructure: a 2 vCPU / 4 GB VPS with PostgreSQL is enough (≈ €5–15 / month). Greenhouse, Lever, RSS, IMAP alerts and Jooble (free plan, 100 requests/day) are free. Adzuna is optional and paid (25 test calls on a new account, then plans from GBP 8/month, December 2026).

## 10.3 Levers if cost is too high

1. Raise the relevance threshold (fewer Sonnet analyses) – the biggest lever.
2. Add excluded keywords / narrow work models (free prefilter).
3. Switch matching to Haiku 5.5 on the AI page (≈ 20× cheaper, lower nuance).
4. Lower `effort` for matching to `low`.
5. Use CV tailoring per section rather than whole-CV regeneration.
