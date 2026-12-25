/**
 * Transparent scoring (formula v1).
 *
 * The LLM never invents the final number. It classifies each employer requirement into one of the
 * six gap categories with evidence; this module turns those assessments plus deterministic checks
 * (salary, location, work model, contract) into dimension scores, an overall score and a confidence
 * value. Every step is explainable in the UI.
 *
 * Key rule: missing information is *unknown*, not *absent*. Requirements in the
 * `confirmation_required` category and preference checks without data are excluded from the score
 * and lower the confidence instead.
 */
import type {
  DimensionScore,
  DimensionScores,
  ExtractedJobFacts,
  GapCategory,
  RequirementAssessment,
  RequirementDimension,
  ScoreExplanation,
  SearchPreferences,
  Seniority,
} from "./types";
import { GAP_CATEGORIES } from "./types";
import { convertCurrency, toMonthly } from "./salary";
import { normalizeCity } from "./text";

export const SCORING_FORMULA_VERSION = "score-v1";

/** Credit given for a requirement in each category (null = excluded as unknown). */
export const CATEGORY_CREDIT: Record<GapCategory, number | null> = {
  fully_matched: 1.0,
  partially_matched: 0.6,
  transferable: 0.45,
  missing_in_cv: 0.75, // very likely possessed, just not documented
  confirmation_required: null, // unknown → excluded, lowers confidence
  actual_gap: 0,
};

export const IMPORTANCE_WEIGHT = { must: 3, nice: 1 } as const;

export const DEFAULT_DIMENSION_WEIGHTS = {
  technical: 0.3,
  experience: 0.3,
  seniority: 0.15,
  business: 0.1,
  preferences: 0.15,
} as const;
export type DimensionKey = keyof typeof DEFAULT_DIMENSION_WEIGHTS;

const DIMENSION_BUCKET: Record<RequirementDimension, Exclude<DimensionKey, "seniority" | "preferences">> = {
  technical: "technical",
  experience: "experience",
  education: "experience",
  language: "experience",
  other: "experience",
  business: "business",
  industry: "business",
};

const SENIORITY_ORDINAL: Record<Seniority, number> = {
  intern: 0,
  junior: 1,
  mid: 2,
  senior: 3,
  lead: 4,
  manager: 4,
  director: 5,
  executive: 6,
};

export interface JobContext {
  workModel: string;
  city: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: string | null;
  contractTypes: string[];
  descriptionLength: number;
}

export interface ScoreResult {
  scores: DimensionScores;
  overall: number;
  confidence: number;
  overqualified: boolean;
  careerRegression: boolean;
  recommendation: "strong_match" | "match" | "consider" | "weak" | "not_recommended";
  explanation: ScoreExplanation;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const round = (v: number) => Math.round(v);

export function requirementBucketScore(reqs: RequirementAssessment[]): { score: number | null; assessed: number; unknown: number } {
  let num = 0;
  let den = 0;
  let unknown = 0;
  for (const r of reqs) {
    const credit = CATEGORY_CREDIT[r.category];
    if (credit === null) {
      unknown++;
      continue;
    }
    const w = IMPORTANCE_WEIGHT[r.importance];
    num += credit * w;
    den += w;
  }
  return { score: den === 0 ? null : (100 * num) / den, assessed: reqs.length - unknown, unknown };
}

export function seniorityScore(job: Seniority | "unknown", candidate: Seniority | "unknown"): { score: number | null; diff: number | null } {
  if (job === "unknown" || candidate === "unknown") return { score: null, diff: null };
  const diff = SENIORITY_ORDINAL[candidate] - SENIORITY_ORDINAL[job];
  const table: Record<string, number> = { "-3": 10, "-2": 35, "-1": 70, "0": 100, "1": 80, "2": 50, "3": 25 };
  const key = String(clamp(diff, -3, 3));
  return { score: table[key], diff };
}

interface PreferenceCheck {
  name: string;
  score: number | null;
  note: string;
}

export function preferenceChecks(job: JobContext, facts: ExtractedJobFacts, prefs: SearchPreferences): PreferenceCheck[] {
  const checks: PreferenceCheck[] = [];
  const wm = job.workModel !== "unknown" ? job.workModel : facts.workModel;

  // Work model
  if (wm === "unknown") checks.push({ name: "work_model", score: null, note: "work model not stated" });
  else if (prefs.workModels.includes(wm as never)) checks.push({ name: "work_model", score: 100, note: `${wm} accepted` });
  else checks.push({ name: "work_model", score: 10, note: `${wm} not in accepted models` });

  // Location (only relevant for hybrid / on-site)
  if (wm === "remote") {
    checks.push({ name: "location", score: 100, note: "remote" });
  } else if (prefs.locations.length > 0) {
    const city = normalizeCity(job.city ?? facts.locations[0] ?? null);
    if (!city) checks.push({ name: "location", score: null, note: "location not stated" });
    else {
      const ok = prefs.locations.some((l) => normalizeCity(l) === city);
      checks.push({ name: "location", score: ok ? 100 : 20, note: ok ? `${city} accepted` : `${city} outside preferred locations` });
    }
  }

  // Salary – compared as monthly amounts in the user's currency
  if (prefs.minSalaryMonthly) {
    const s = facts.salary;
    const max = job.salaryMax ?? job.salaryMin ?? s?.max ?? s?.min ?? null;
    const currency = job.salaryCurrency ?? s?.currency ?? null;
    const period = (job.salaryPeriod ?? s?.period ?? "month") as "month" | "year" | "hour" | "day" | "week";
    const monthly = convertCurrency(toMonthly(max, period), currency, prefs.salaryCurrency);
    if (monthly == null) checks.push({ name: "salary", score: null, note: "salary not disclosed" });
    else if (monthly >= prefs.minSalaryMonthly) checks.push({ name: "salary", score: 100, note: "meets expectation" });
    else if (monthly >= 0.85 * prefs.minSalaryMonthly) checks.push({ name: "salary", score: 60, note: "slightly below expectation" });
    else checks.push({ name: "salary", score: 15, note: "below expectation" });
  }

  // Contract type
  if (!prefs.contractTypes.includes("any") && prefs.contractTypes.length) {
    const offered = job.contractTypes.length ? job.contractTypes : facts.contractTypes;
    if (!offered.length) checks.push({ name: "contract", score: null, note: "contract type not stated" });
    else {
      const ok = offered.some((c) => prefs.contractTypes.includes(c.toLowerCase()));
      checks.push({ name: "contract", score: ok ? 100 : 30, note: ok ? "contract accepted" : `offered: ${offered.join(", ")}` });
    }
  }

  // Required languages the user does not work in
  const missingLang = facts.languages.filter((l) => l.required && !prefs.languages.includes(l.language.toLowerCase().slice(0, 2)));
  if (missingLang.length) checks.push({ name: "language", score: 30, note: `requires ${missingLang.map((l) => l.language).join(", ")}` });

  return checks;
}

export function recommendationFor(overall: number): ScoreResult["recommendation"] {
  if (overall >= 80) return "strong_match";
  if (overall >= 65) return "match";
  if (overall >= 50) return "consider";
  if (overall >= 35) return "weak";
  return "not_recommended";
}

export function computeScores(input: {
  requirements: RequirementAssessment[];
  facts: ExtractedJobFacts;
  job: JobContext;
  preferences: SearchPreferences;
  aiRegressionFlag?: boolean;
  weights?: Partial<typeof DEFAULT_DIMENSION_WEIGHTS>;
  personalization?: { delta: number; reasons: string[] };
}): ScoreResult {
  const weights = { ...DEFAULT_DIMENSION_WEIGHTS, ...(input.weights ?? {}) };
  const unknowns: string[] = [];
  const caps: string[] = [];

  const buckets: Record<"technical" | "experience" | "business", RequirementAssessment[]> = { technical: [], experience: [], business: [] };
  for (const r of input.requirements) buckets[DIMENSION_BUCKET[r.dimension] ?? "experience"].push(r);

  const dim = (key: "technical" | "experience" | "business"): DimensionScore => {
    const b = requirementBucketScore(buckets[key]);
    if (b.score === null) unknowns.push(`${key}: no assessable requirements`);
    return {
      score: b.score === null ? null : round(b.score),
      weight: weights[key],
      basis: `${b.assessed} requirement(s) assessed${b.unknown ? `, ${b.unknown} awaiting confirmation` : ""}`,
    };
  };

  const sen = seniorityScore(input.facts.seniority, input.facts.candidateSeniority);
  if (sen.score === null) unknowns.push("seniority: level not determinable");

  const prefChecks = preferenceChecks(input.job, input.facts, input.preferences);
  const knownPref = prefChecks.filter((c) => c.score !== null);
  for (const c of prefChecks.filter((c) => c.score === null)) unknowns.push(`preferences: ${c.note}`);
  const prefScore = knownPref.length ? round(knownPref.reduce((a, c) => a + (c.score as number), 0) / knownPref.length) : null;

  const scores: DimensionScores = {
    technical: dim("technical"),
    experience: dim("experience"),
    seniority: {
      score: sen.score,
      weight: weights.seniority,
      basis:
        sen.diff === null
          ? "insufficient data"
          : `role ${input.facts.seniority}, candidate ${input.facts.candidateSeniority} (${sen.diff > 0 ? "+" : ""}${sen.diff} level)`,
    },
    business: dim("business"),
    preferences: {
      score: prefScore,
      weight: weights.preferences,
      basis: prefChecks.map((c) => `${c.name}: ${c.note}`).join("; ") || "no preference data",
    },
  };

  let num = 0;
  let den = 0;
  for (const d of Object.values(scores)) {
    if (d.score === null) continue;
    num += d.score * d.weight;
    den += d.weight;
  }
  const overallRaw = den === 0 ? 0 : num / den;
  let overall = overallRaw;

  // Knock-out caps for confirmed must-have gaps
  const mustGaps = input.requirements.filter((r) => r.importance === "must" && r.category === "actual_gap").length;
  if (mustGaps >= 2) {
    overall = Math.min(overall, 50);
    caps.push(`${mustGaps} must-have requirements are actual gaps → capped at 50`);
  } else if (mustGaps === 1) {
    overall = Math.min(overall, 65);
    caps.push("1 must-have requirement is an actual gap → capped at 65");
  }

  const overqualified = sen.diff !== null && sen.diff >= 2;
  const careerRegression = Boolean(input.aiRegressionFlag) || (sen.diff !== null && sen.diff >= 2);
  if (careerRegression) {
    overall = Math.min(overall, 60);
    caps.push("responsibility scope below current level (career regression) → capped at 60");
  }

  // Confidence: how much of the picture is actually known
  const counts = Object.fromEntries(GAP_CATEGORIES.map((c) => [c, 0])) as Record<GapCategory, number>;
  for (const r of input.requirements) counts[r.category]++;
  let confidence = 100;
  for (const r of input.requirements) if (r.category === "confirmation_required") confidence -= r.importance === "must" ? 8 : 4;
  if (input.job.descriptionLength < 600) {
    confidence -= 15;
    unknowns.push("job description is short");
  }
  if (input.requirements.length === 0) confidence -= 30;
  confidence -= 8 * Object.values(scores).filter((d) => d.score === null).length;
  const meanAiConfidence = input.requirements.length
    ? input.requirements.reduce((a, r) => a + clamp(r.confidence, 0, 1), 0) / input.requirements.length
    : 0.5;
  confidence = clamp(round(confidence * (0.5 + 0.5 * meanAiConfidence)), 5, 100);

  const finalOverall = clamp(round(overall), 0, 100);
  return {
    scores,
    overall: finalOverall,
    confidence,
    overqualified,
    careerRegression,
    recommendation: recommendationFor(finalOverall),
    explanation: {
      formulaVersion: SCORING_FORMULA_VERSION,
      overallRaw: round(overallRaw),
      caps,
      unknowns,
      counts,
      personalization: input.personalization ?? { delta: 0, reasons: [] },
    },
  };
}
