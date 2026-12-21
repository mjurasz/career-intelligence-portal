import { describe, expect, it } from "vitest";
import { computeScores, requirementBucketScore, seniorityScore } from "@/server/domain/scoring";
import { DEFAULT_SEARCH_PREFERENCES, type ExtractedJobFacts, type RequirementAssessment } from "@/server/domain/types";

const req = (p: Partial<RequirementAssessment>): RequirementAssessment => ({
  id: "r", text: "x", skillName: "x", importance: "must", dimension: "technical", category: "fully_matched", evidence: "", profileRefs: [], confidence: 0.9, cvSuggestion: null, question: null, ...p,
});
const facts: ExtractedJobFacts = {
  roleFamily: "Solution Architecture", seniority: "senior", candidateSeniority: "senior", responsibilityScope: "", managesPeople: false, industry: "banking",
  workModel: "remote", locations: [], contractTypes: ["b2b"], salary: null, languages: [], adLanguage: "en",
};
const job = { workModel: "remote", city: null, salaryMin: null, salaryMax: null, salaryCurrency: null, salaryPeriod: null, contractTypes: ["b2b"], descriptionLength: 2000 };

describe("requirementBucketScore", () => {
  it("excludes confirmation_required from the score (unknown ≠ missing)", () => {
    const withUnknown = requirementBucketScore([req({ category: "fully_matched" }), req({ category: "confirmation_required" })]);
    expect(withUnknown.score).toBe(100);
    expect(withUnknown.unknown).toBe(1);
  });
  it("weights must-haves 3x nice-to-haves", () => {
    const r = requirementBucketScore([req({ category: "fully_matched", importance: "must" }), req({ category: "actual_gap", importance: "nice" })]);
    expect(r.score).toBe(75);
  });
  it("returns null when nothing is assessable", () => {
    expect(requirementBucketScore([req({ category: "confirmation_required" })]).score).toBeNull();
  });
});

describe("seniorityScore", () => {
  it("rewards equal level and flags large over-qualification", () => {
    expect(seniorityScore("senior", "senior").score).toBe(100);
    expect(seniorityScore("mid", "director").diff).toBe(3);
    expect(seniorityScore("mid", "director").score).toBe(25);
    expect(seniorityScore("unknown", "senior").score).toBeNull();
  });
});

describe("computeScores", () => {
  it("produces transparent dimension scores and a high overall for a strong match", () => {
    const r = computeScores({ requirements: [req({ dimension: "technical" }), req({ dimension: "experience" }), req({ dimension: "industry", importance: "nice" })], facts, job, preferences: DEFAULT_SEARCH_PREFERENCES });
    expect(r.scores.technical.score).toBe(100);
    expect(r.scores.preferences.score).toBe(100);
    expect(r.overall).toBeGreaterThanOrEqual(90);
    expect(r.recommendation).toBe("strong_match");
  });

  it("caps the overall score when a must-have is an actual gap", () => {
    const r = computeScores({ requirements: [req({}), req({}), req({ category: "actual_gap" })], facts, job, preferences: DEFAULT_SEARCH_PREFERENCES });
    expect(r.overall).toBeLessThanOrEqual(65);
    expect(r.explanation.caps.length).toBe(1);
  });

  it("flags career regression and over-qualification", () => {
    const r = computeScores({ requirements: [req({})], facts: { ...facts, seniority: "junior", candidateSeniority: "manager" }, job, preferences: DEFAULT_SEARCH_PREFERENCES });
    expect(r.overqualified).toBe(true);
    expect(r.careerRegression).toBe(true);
    expect(r.overall).toBeLessThanOrEqual(60);
  });

  it("lowers confidence (not the score) when information is missing", () => {
    const known = computeScores({ requirements: [req({}), req({})], facts, job, preferences: DEFAULT_SEARCH_PREFERENCES });
    const unknown = computeScores({ requirements: [req({}), req({ category: "confirmation_required" }), req({ category: "confirmation_required" })], facts, job, preferences: DEFAULT_SEARCH_PREFERENCES });
    expect(unknown.scores.technical.score).toBe(known.scores.technical.score);
    expect(unknown.confidence).toBeLessThan(known.confidence);
  });

  it("checks salary against expectations in a common currency and period", () => {
    const prefs = { ...DEFAULT_SEARCH_PREFERENCES, minSalaryMonthly: 30000 };
    const low = computeScores({ requirements: [req({})], facts, job: { ...job, salaryMax: 120000, salaryCurrency: "PLN", salaryPeriod: "year" }, preferences: prefs });
    const ok = computeScores({ requirements: [req({})], facts, job: { ...job, salaryMax: 9000, salaryCurrency: "EUR", salaryPeriod: "month" }, preferences: prefs });
    expect(low.scores.preferences.basis).toContain("below expectation");
    expect(ok.scores.preferences.basis).toContain("meets expectation");
  });

  it("treats undisclosed salary as unknown, not as a mismatch", () => {
    const prefs = { ...DEFAULT_SEARCH_PREFERENCES, minSalaryMonthly: 30000 };
    const r = computeScores({ requirements: [req({})], facts, job, preferences: prefs });
    expect(r.explanation.unknowns.some((u) => u.includes("salary"))).toBe(true);
    expect(r.scores.preferences.score).toBe(100);
  });
});
