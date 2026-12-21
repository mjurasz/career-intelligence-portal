# 7. Scoring model (`score-v1`)

The LLM **classifies**; code **scores**. Scores are therefore reproducible, explainable and versioned (`domain/scoring.ts`, `SCORING_FORMULA_VERSION`).

## 7.1 Requirement credit

Each employer requirement is classified into one gap category and weighted by importance (must = 3, nice = 1):

| Category | Credit | Meaning |
|---|---|---|
| Fully matched | 1.00 | Documented at the required level |
| Partially matched | 0.60 | Related or shorter/lower-level experience |
| Transferable | 0.45 | Analogous experience in another context (never shown as direct experience) |
| Missing in CV | 0.75 | Very likely possessed (implied by documented work) but not written down |
| Confirmation required | *excluded* | Unknown – **not** a gap; lowers confidence and creates a question |
| Actual gap | 0.00 | Profile shows the candidate lacks it |

Dimension score (technical, experience, business) = 100 × Σ(credit × weight) / Σ(weight) over assessable requirements in that dimension. A dimension with no assessable requirement is `null` and excluded – missing data never counts as missing competence.

## 7.2 Dimensions and weights

| Dimension | Weight | Source |
|---|---|---|
| Technical fit | 0.30 | technical requirements |
| Experience fit | 0.30 | experience, education, language, other requirements |
| Seniority fit | 0.15 | role level vs. candidate level: same 100; role one level higher 70, two 35, three+ 10 (stretch); role one level lower 80, two 50, three+ 25 (regression) |
| Business & industry fit | 0.10 | business and industry requirements |
| Employment preferences fit | 0.15 | work model, location, salary floor, contract type (each check null when the ad is silent) |

Overall = weighted mean of the non-null dimensions, then caps:

- 1 must-have actual gap → max 65; 2 or more → max 50;
- career regression (role ≥ 2 levels below current, or flagged by the AI) → max 60; over-qualification is flagged separately.

Personalisation (learned preferences) adds −10…+10 to produce the board's ranking score; the raw score is always kept and shown.

## 7.3 Confidence (0–100)

Starts at 100; −8 per must-have and −4 per nice-to-have `confirmation_required`; −15 for short descriptions (< 600 chars); −30 if no requirements were extracted; −8 per null dimension; finally multiplied by (0.5 + 0.5 × mean AI per-requirement confidence). Answering questions raises confidence on the next analysis.

## 7.4 Recommendation bands

≥ 80 strong match · ≥ 65 match · ≥ 50 consider · ≥ 35 weak · below not recommended.

## 7.5 Explanation stored with every analysis

`overallRaw`, applied caps, unknowns (what was excluded and why), counts per category, personalisation delta with reasons, the per-dimension basis text, formula version, prompt version and model. All of it is displayed on the job's Matching tab.
