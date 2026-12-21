import { describe, expect, it } from "vitest";
import { applyChanges, cvToMarkdown, extractTechTerms, immutableFieldsPreserved, validateChange } from "@/server/domain/cv";
import type { CvChange, CvDocument } from "@/server/domain/types";

const base: CvDocument = {
  language: "en",
  header: { fullName: "Jan Kowalski", headline: "IT Project Manager" },
  sections: [
    { id: "s1", type: "summary", title: "Summary", text: "IT manager with 12 years of experience.", items: [] },
    {
      id: "s2", type: "experience", title: "Experience", items: [
        { id: "s2i1", title: "IT Project Manager", organization: "Bank X", startDate: "2018-01", endDate: null, bullets: [{ id: "s2i1b1", text: "Led integration of SAP HR with the CRM using REST APIs" }, { id: "s2i1b2", text: "Managed a team of 8 engineers" }] },
        { id: "s2i2", title: "Business Analyst", organization: "Telco Y", startDate: "2014-03", endDate: "2017-12", bullets: [{ id: "s2i2b1", text: "Gathered requirements" }] },
      ],
    },
  ],
};
const change = (p: Partial<CvChange>): CvChange => ({ id: "c", op: "replace_bullet", sectionId: "s2", itemId: "s2i1", bulletId: "s2i1b1", before: null, after: null, order: null, justification: "", requirementIds: [], requirementTexts: [], factRefs: [], status: "accepted", origin: "ai", ...p });
const facts = { text: "Led integration of SAP HR with the CRM using REST APIs. Managed a team of 8 engineers. middleware", forbiddenSkills: ["Kubernetes", "TOGAF"] };

describe("validateChange", () => {
  it("accepts a truthful rephrasing", () => {
    expect(validateChange(base, change({ after: "Designed the integration architecture between SAP HR and CRM based on REST APIs" }), facts).ok).toBe(true);
  });
  it("rejects invented numbers", () => {
    const r = validateChange(base, change({ after: "Led integration of SAP HR with the CRM, cutting costs by 30%" }), facts);
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("30");
  });
  it("keeps numbers that exist in verified facts", () => {
    expect(validateChange(base, change({ bulletId: "s2i1b2", after: "Led a team of 8 engineers delivering integrations" }), facts).ok).toBe(true);
  });
  it("rejects unverified technical terms", () => {
    const r = validateChange(base, change({ after: "Led SAP HR integration on AWS Lambda" }), facts);
    expect(r.ok).toBe(false);
  });
  it("rejects forbidden (unconfirmed) competences", () => {
    const r = validateChange(base, change({ op: "add_bullet", bulletId: null, after: "Experience with kubernetes deployments" }), facts);
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("Kubernetes");
  });
  it("rejects reorders that are not permutations", () => {
    expect(validateChange(base, change({ op: "reorder_items", order: ["s2i1"] }), facts).ok).toBe(false);
    expect(validateChange(base, change({ op: "reorder_items", order: ["s2i2", "s2i1"] }), facts).ok).toBe(true);
  });
  it("rejects unknown targets", () => {
    expect(validateChange(base, change({ bulletId: "nope", after: "x" }), facts).ok).toBe(false);
  });
});

describe("applyChanges", () => {
  it("never mutates the base and preserves immutable experience fields", () => {
    const snapshot = JSON.stringify(base);
    const out = applyChanges(base, [
      change({ after: "Designed SAP HR – CRM integration (REST APIs)" }),
      change({ op: "reorder_items", order: ["s2i2", "s2i1"] }),
      change({ op: "replace_section_text", sectionId: "s1", itemId: null, bulletId: null, after: "New summary" }),
      change({ op: "remove_bullet", bulletId: "s2i1b2", status: "rejected" }),
    ]);
    expect(JSON.stringify(base)).toBe(snapshot);
    expect(out.sections[1].items[0].id).toBe("s2i2");
    expect(out.sections[0].text).toBe("New summary");
    expect(out.sections[1].items[1].bullets).toHaveLength(2); // rejected removal not applied
    expect(immutableFieldsPreserved(base, out)).toBe(true);
  });
  it("renders markdown", () => {
    expect(cvToMarkdown(base)).toContain("### IT Project Manager — Bank X");
  });
});

describe("extractTechTerms", () => {
  it("finds acronyms and product names but not ordinary words", () => {
    expect(extractTechTerms("Built APIs in TypeScript and C# on Node.js for the Bank")).toEqual(expect.arrayContaining(["APIs", "TypeScript", "C#", "Node.js"]));
    expect(extractTechTerms("Managed the team")).toEqual([]);
  });
});
