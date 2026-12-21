# 8. Prompt design

Prompts live in `src/server/ai/prompts/index.ts`; output schemas in `prompts/schemas.ts`.

## 8.1 Conventions

1. **Versioned** – each prompt has `id` and semver `version`; the version is stored with every output (`job_analyses.prompt_version`, `cv_versions.prompt_version`, `ai_calls`). Any wording change bumps the version, which also invalidates the response cache.
2. **Stable system prompt** – no per-request data, so it is cacheable. The candidate's profile context is a second cacheable block; the per-request content (job ad, documents) comes last.
3. **Untrusted content isolation** – every external text is wrapped as `<untrusted_<nonce> source="…">…</untrusted_<nonce>>` and the shared `SECURITY_PREAMBLE` tells the model to treat it as data only, ignore instructions inside it and report suspected injection in a dedicated field.
4. **Structured outputs** – responses are constrained by Zod schemas through the API's structured-output support and validated again after the call. No free-text parsing.
5. **Classification over scoring** – models classify and explain; arithmetic happens in code (see 07-scoring).
6. **Truthfulness rules in the prompt *and* in code** – e.g. CV tailoring states "never invent numbers / skills / titles", and `validateChange` enforces it independently.
7. **Language** – output language follows the source (job ad or CV) or the explicit target language (PL/EN).

## 8.2 Catalogue

| Prompt | Input | Output (schema) |
|---|---|---|
| `career-profile-analyzer` 1.0.0 | Redacted document texts | headline, summary, seniority, years, industries, experiences, education, certifications, languages, skills (with basis explicit/inferred + evidence), transferable skills, projects |
| `cv-structurer` 1.0.0 | Primary CV text | Sections → items → bullets, preserving wording (basis for tailoring and diff) |
| `career-recommendation` 1.0.0 | Profile summary | Career paths with fit, rationale, keywords, stretch flag |
| `job-discovery` 1.0.0 | Profile summary, paths, preferences | Search queries |
| `job-classification` 1.0.0 | Short profile + ad title/excerpt | relevance 0–100, category, reason |
| `job-matching` 1.0.0 | Profile context + ad | facts, requirements (6 categories, evidence, confidence, cvSuggestion, question), summary, growth, red flags, regression flag |
| `question-triage` 1.0.0 | New questions + previously answered ones | ask / already_answered per question |
| `cv-tailoring` 1.0.0 | Structured CV, verified facts, confirmed answers, requirements, target language | Edit operations with justification, requirement ids, fact refs |
| `user-preference` 1.0.0 | Decision history, current preferences | Insights + suggestions (never auto-applied) |

## 8.3 Evaluating prompt changes

Integration tests run the whole pipeline with a deterministic test double to guarantee the *contract* (schemas, validator, scoring). Before bumping a prompt version for real use, re-run a sample of stored offers (their analyses keep the previous version for comparison) and compare category distributions, validator rejection rate and cost on the AI page.
