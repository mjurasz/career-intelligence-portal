/** Integration test helpers: isolated test database + a deterministic AI test double. */
import { sql } from "drizzle-orm";
import { db } from "@/server/infrastructure/db/client";
import { runMigrations } from "@/server/infrastructure/db/migrate";
import type { AiProvider, StructuredRequest, StructuredResponse } from "@/server/ai/types";

export async function resetDatabase() {
  await runMigrations();
  await db().execute(sql`truncate users, ai_cache, system_events cascade`);
}

/**
 * Test double for the AI provider (NOT used in production). Returns canned, schema-valid outputs
 * keyed by prompt id so the full pipeline can be exercised without network access or cost.
 */
export class FakeAiProvider implements AiProvider {
  readonly name = "fake";
  calls: { promptId: string; userContent: string; cachedContext?: string }[] = [];
  constructor(private responses: Record<string, (req: StructuredRequest<unknown>) => unknown>) {}
  async generateStructured<T>(req: StructuredRequest<T>): Promise<StructuredResponse<T>> {
    this.calls.push({ promptId: req.promptId, userContent: req.userContent, cachedContext: req.cachedContext });
    const fn = this.responses[req.promptId];
    if (!fn) throw new Error(`No fake response for ${req.promptId}`);
    return { data: fn(req as StructuredRequest<unknown>) as T, model: req.model, latencyMs: 1, usage: { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0 } };
  }
}

export const SAMPLE_CV = `Jan Kowalski
jan.kowalski@example.com | +48 600 700 800

PROFILE
IT manager with 12 years of experience in banking and HR technology.

EXPERIENCE
IT Project Manager — Example Bank — 2018-01 – present
• Led integration of SAP HR with the CRM using REST APIs and middleware
• Managed a team of 8 engineers
Business Analyst — Example Telco — 2014-03 – 2017-12
• Gathered requirements for billing systems

SKILLS
Project management, SAP HR, REST APIs, Business analysis, Stakeholder management

LANGUAGES
Polish – native; English – C1`;

export const fakeResponses: Record<string, (req: StructuredRequest<unknown>) => unknown> = {
  "career-profile-analyzer": () => ({
    headline: "IT Project Manager – banking & HR technology",
    summary: "IT manager with 12 years of experience.",
    seniority: "manager",
    yearsOfExperience: 12,
    industries: ["Banking", "Telecommunications"],
    experiences: [
      { company: "Example Bank", title: "IT Project Manager", startDate: "2018-01", endDate: null, location: null, summary: null, responsibilities: ["Led integration of SAP HR with the CRM using REST APIs and middleware"], achievements: [], technologies: ["SAP HR", "REST APIs"], industries: ["Banking"], teamSize: 8, managementDescription: "Team of 8 engineers" },
      { company: "Example Telco", title: "Business Analyst", startDate: "2014-03", endDate: "2017-12", location: null, summary: null, responsibilities: ["Gathered requirements for billing systems"], achievements: [], technologies: [], industries: ["Telecommunications"], teamSize: null, managementDescription: null },
    ],
    education: [],
    certifications: [],
    languages: [{ language: "Polish", level: "native" }, { language: "English", level: "C1" }],
    projects: [],
    skills: [
      { name: "Project management", category: "management", basis: "explicit", evidence: "Skills section", years: 8 },
      { name: "SAP HR", category: "tool", basis: "explicit", evidence: "Led integration of SAP HR", years: 6 },
      { name: "API design", category: "technical", basis: "inferred", evidence: "Integration using REST APIs", years: null },
      { name: "System integration", category: "technical", basis: "inferred", evidence: "SAP HR – CRM integration", years: null },
    ],
    transferableSkills: [{ name: "Stakeholder management", evidence: "PM role" }],
    injectionSuspected: false,
  }),
  "cv-structurer": () => ({
    language: "en",
    headline: null,
    sections: [
      { type: "summary", title: "Profile", text: "IT manager with 12 years of experience in banking and HR technology.", items: [] },
      { type: "experience", title: "Experience", text: null, items: [
        { title: "IT Project Manager", organization: "Example Bank", location: null, startDate: "2018-01", endDate: null, text: null, bullets: [{ text: "Led integration of SAP HR with the CRM using REST APIs and middleware" }, { text: "Managed a team of 8 engineers" }] },
        { title: "Business Analyst", organization: "Example Telco", location: null, startDate: "2014-03", endDate: "2017-12", text: null, bullets: [{ text: "Gathered requirements for billing systems" }] },
      ] },
      { type: "skills", title: "Skills", text: null, items: [{ title: null, organization: null, location: null, startDate: null, endDate: null, text: "Project management, SAP HR, REST APIs, Business analysis, Stakeholder management", bullets: [] }] },
    ],
  }),
  "career-recommendation": () => ({ paths: [
    { title: "Solution Architect", rationale: "Integration design at Example Bank", fitScore: 72, searchKeywords: ["Solution Architect", "Architekt rozwiązań"], isStretch: false },
    { title: "Technical Product Manager (HR Tech)", rationale: "SAP HR + PM", fitScore: 65, searchKeywords: ["Technical Product Manager"], isStretch: true },
  ] }),
  "job-discovery": () => ({ queries: [{ keywords: "solution architect", rationale: "main path" }] }),
  "job-classification": () => ({ isJobAd: true, roleFamily: "Enterprise Architecture", relevance: 80, seniority: "senior", adLanguage: "en", workModel: "remote", reason: "Integration-heavy architecture role" }),
  "job-matching": () => ({
    facts: { roleFamily: "Enterprise Architecture", seniority: "senior", candidateSeniority: "manager", responsibilityScope: "Architecture roadmap", managesPeople: false, industry: "Software", workModel: "remote", locations: ["Poland"], contractTypes: ["b2b"], salary: null, languages: [{ language: "English", level: "C1", required: true }], adLanguage: "en" },
    requirements: [
      { text: "Experience in enterprise integration architecture", skillName: "Enterprise integration architecture", importance: "must", dimension: "technical", category: "missing_in_cv", evidence: "Led SAP HR – CRM integration with middleware", profileRefs: ["System integration"], confidence: 0.8, cvSuggestion: "Designed integration architecture between SAP HR and CRM", question: "Did you design the integration architecture (patterns, middleware choice) for the SAP HR – CRM integration?" },
      { text: "10+ years in IT", skillName: "IT experience", importance: "must", dimension: "experience", category: "fully_matched", evidence: "12 years", profileRefs: [], confidence: 0.95, cvSuggestion: null, question: null },
      { text: "TOGAF certification", skillName: "TOGAF", importance: "nice", dimension: "education", category: "confirmation_required", evidence: "Not mentioned", profileRefs: [], confidence: 0.6, cvSuggestion: null, question: "Do you hold a TOGAF certification?" },
      { text: "Kubernetes", skillName: "Kubernetes", importance: "nice", dimension: "technical", category: "actual_gap", evidence: "No container platform experience", profileRefs: [], confidence: 0.7, cvSuggestion: null, question: null },
    ],
    summary: "Strong integration background; architecture title not held before.",
    growthPotential: "Move from delivery management into architecture.",
    redFlags: [],
    careerRegression: false,
    injectionSuspected: false,
  }),
  "question-triage": () => ({ decisions: [] }),
  "cv-tailoring": () => ({
    targetLanguage: "en",
    notes: "",
    changes: [
      { op: "replace_section_text", sectionId: "s1", itemId: null, bulletId: null, after: "IT manager with 12 years of experience, focused on system integration in banking and HR technology.", order: null, justification: "Foreground integration experience", requirementIds: ["r1", "r2"], factRefs: ["System integration"] },
      { op: "replace_bullet", sectionId: "s2", itemId: "s2i1", bulletId: "s2i1b1", after: "Designed integration architecture between SAP HR and the CRM based on REST APIs and middleware", order: null, justification: "Employer terminology", requirementIds: ["r1"], factRefs: ["cv:s2i1b1"] },
      { op: "add_bullet", sectionId: "s2", itemId: "s2i1", bulletId: null, after: "Reduced integration costs by 40%", order: null, justification: "Impact", requirementIds: [], factRefs: [] },
      { op: "add_bullet", sectionId: "s2", itemId: "s2i1", bulletId: null, after: "Deployed services on Kubernetes", order: null, justification: "Requirement", requirementIds: ["r4"], factRefs: [] },
      { op: "reorder_items", sectionId: "s2", itemId: null, bulletId: null, after: null, order: ["s2i1", "s2i2"], justification: "Most relevant first", requirementIds: [], factRefs: [] },
    ],
  }),
  "user-preference": () => ({ insights: ["Prefers remote roles"], suggestions: [] }),
};
