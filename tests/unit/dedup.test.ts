import { describe, expect, it } from "vitest";
import { decideDedup, jobFingerprint } from "@/server/domain/dedup";
import { baseJob } from "@/server/integrations/normalize";
import { diceSimilarity, normalizeCompany, normalizeSkillKey, normalizeTitle } from "@/server/domain/text";

const job = (title: string, company: string, city = "Warszawa", workModel: "remote" | "hybrid" = "hybrid") => baseJob({ externalId: title, sourceType: "test", title, companyName: company, city, workModel });

describe("normalisation", () => {
  it("strips legal suffixes and diacritics from company names", () => {
    expect(normalizeCompany("Grupa Łódź Sp. z o.o.")).toBe("grupa lodz");
    expect(normalizeCompany("ACME S.A.")).toBe("acme");
  });
  it("removes gender markers from titles", () => {
    expect(normalizeTitle("Solution Architect (k/m)")).toBe("solution architect");
  });
  it("maps skill synonyms to a stable key", () => {
    expect(normalizeSkillKey("Amazon Web Services")).toBe("aws");
    expect(normalizeSkillKey("K8s")).toBe("kubernetes");
  });
  it("computes similarity", () => {
    expect(diceSimilarity("senior solution architect", "senior solutions architect")).toBeGreaterThan(0.9);
  });
});

describe("decideDedup", () => {
  const now = new Date("2026-12-01");
  const cand = (id: string, title: string, company: string, availability = "active") => {
    const j = job(title, company);
    return { id, fingerprint: jobFingerprint(j), title, companyName: company, city: "Warszawa", workModel: "hybrid", lastSeenAt: new Date("2026-11-25"), availability };
  };
  it("detects the same offer published on another portal", () => {
    const d = decideDedup(job("Solution Architect (k/m)", "ACME Sp. z o.o."), [cand("a", "Solution Architect", "ACME")], now);
    expect(d).toEqual({ kind: "duplicate", jobId: "a", reason: "fingerprint" });
  });
  it("detects near-identical titles from the same company", () => {
    const d = decideDedup(job("Senior Solutions Architect", "ACME"), [cand("a", "Senior Solution Architect", "ACME")], now);
    expect(d.kind).toBe("duplicate");
  });
  it("does not merge different roles of the same company", () => {
    expect(decideDedup(job("Product Manager", "ACME"), [cand("a", "Solution Architect", "ACME")], now).kind).toBe("new");
  });
  it("recognises a re-published expired offer", () => {
    expect(decideDedup(job("Solution Architect", "ACME"), [cand("a", "Solution Architect", "ACME", "expired")], now)).toEqual({ kind: "repost", jobId: "a" });
  });
});
