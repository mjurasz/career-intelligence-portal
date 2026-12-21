import { describe, expect, it } from "vitest";
import { applySignal, isExplorationCandidate, personalizationDelta, signalsFromFeedback } from "@/server/domain/learning";
import { prefilterJob } from "@/server/domain/prefilter";
import { DEFAULT_SEARCH_PREFERENCES } from "@/server/domain/types";
import { baseJob } from "@/server/integrations/normalize";

const fj = { category: "Business Analysis", industry: "Banking", workModel: "onsite", seniority: "mid", companyName: "ACME", city: "Gdańsk" };

describe("learning", () => {
  it("derives signals from a rejection reason", () => {
    expect(signalsFromFeedback("rejected", fj, "industry")).toEqual([{ dimension: "industry", value: "banking", delta: -0.4 }]);
    expect(signalsFromFeedback("rejected", fj, "salary_too_low")).toEqual([]);
  });
  it("decays and clamps weights and respects locks", () => {
    let p = applySignal(undefined, { dimension: "industry", value: "banking", delta: -0.6 });
    p = applySignal(p, { dimension: "industry", value: "banking", delta: -0.6 });
    expect(p.weight).toBeCloseTo(-1, 1);
    expect(applySignal({ ...p, locked: true }, { dimension: "industry", value: "banking", delta: 1 }).weight).toBe(p.weight);
  });
  it("limits personalisation to ±10 and never penalises exploration", () => {
    const prefs = [{ dimension: "company", value: "acme", weight: -1, evidenceCount: 3, locked: false }, { dimension: "industry", value: "banking", weight: -1, evidenceCount: 3, locked: false }];
    expect(personalizationDelta(fj, prefs, false).delta).toBe(-10);
    expect(personalizationDelta(fj, prefs, true).delta).toBe(0);
  });
  it("marks unexplored role families with decent scores as exploration", () => {
    expect(isExplorationCandidate("Product Management", 60, [])).toBe(true);
    expect(isExplorationCandidate("Product Management", 40, [])).toBe(false);
  });
});

describe("prefilterJob", () => {
  const prefs = { ...DEFAULT_SEARCH_PREFERENCES, excludedKeywords: ["junior"], locations: ["Warszawa"], workModels: ["remote" as const] };
  it("rejects excluded keywords and unacceptable work models", () => {
    expect(prefilterJob(baseJob({ externalId: "1", sourceType: "t", title: "Junior Analyst", workModel: "remote" }), prefs).pass).toBe(false);
    expect(prefilterJob(baseJob({ externalId: "1", sourceType: "t", title: "Architect", workModel: "onsite", city: "Kraków" }), prefs).pass).toBe(false);
  });
  it("accepts on-site roles in accepted cities and unknown data", () => {
    expect(prefilterJob(baseJob({ externalId: "1", sourceType: "t", title: "Architect", workModel: "onsite", city: "Warsaw" }), prefs).pass).toBe(true);
    expect(prefilterJob(baseJob({ externalId: "1", sourceType: "t", title: "Architect" }), prefs).pass).toBe(true);
  });
});
