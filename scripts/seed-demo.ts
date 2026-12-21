/**
 * DEMO DATA seeder. Creates a separate demo account filled with clearly labelled, fictional data
 * (every row carries is_demo = true and the UI shows a "DEMO DATA" badge). No AI calls are made:
 * analyses are hand-written examples scored with the real deterministic scoring formula.
 *
 *   npm run db:seed -- --email demo@example.com
 * Password: CIP_PASSWORD env or prompt. Refuses to seed into an account that already has data.
 * To remove demo data, delete the demo account (Settings → Delete account).
 */
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { eq, inArray } from "drizzle-orm";
import { db, schema, closeDb } from "@/server/infrastructure/db/client";
import { runMigrations } from "@/server/infrastructure/db/migrate";
import { createUser } from "@/server/application/user-service";
import { ingestPostings } from "@/server/application/job-service";
import { computeScores, SCORING_FORMULA_VERSION } from "@/server/domain/scoring";
import { contentHash } from "@/server/domain/dedup";
import { normalizeSkillKey } from "@/server/domain/text";
import { DEFAULT_SEARCH_PREFERENCES, type CvChange, type CvDocument, type ExtractedJobFacts, type NormalizedJob, type RequirementAssessment, type SearchPreferences } from "@/server/domain/types";

const DEMO = "(DEMO)";

const CV_TEXT = `DEMO DATA – fictional person
Anna Demo
IT Project Manager

EXPERIENCE
IT Project Manager — Demo Bank S.A. ${DEMO} — 2019-02 – present
• Led delivery of a core-banking integration programme across 4 teams
• Introduced Scrum and quarterly planning for 25 engineers
• Coordinated vendors and the security/compliance review process
Business Analyst — Demo Telco ${DEMO} — 2015-06 – 2019-01
• Gathered and documented requirements for billing systems
• Prepared UAT scenarios with business stakeholders

SKILLS
Project management, Scrum, Stakeholder management, Business analysis, Jira, SQL, Vendor management

LANGUAGES
Polish – native; English – C1`;

const PREFS: SearchPreferences = {
  ...DEFAULT_SEARCH_PREFERENCES,
  desiredRoles: ["IT Project Manager", "Delivery Manager", "Program Manager"],
  locations: ["Warszawa"],
  homeCity: "Warszawa",
  workModels: ["remote", "hybrid"],
  minSalaryMonthly: 18000,
  seniorityLevels: ["senior", "lead", "manager"],
  languages: ["pl", "en"],
};

const BASE_CV: CvDocument = {
  language: "en",
  header: { fullName: "Anna Demo", headline: "IT Project Manager", contactLine: "anna.demo@example.com" },
  sections: [
    { id: "s1", type: "summary", title: "Summary", text: "IT project manager with 9 years of experience in banking and telecommunications, combining delivery management with business analysis.", items: [] },
    {
      id: "s2", type: "experience", title: "Experience", items: [
        { id: "s2i1", title: "IT Project Manager", organization: `Demo Bank S.A. ${DEMO}`, startDate: "2019-02", endDate: null, bullets: [
          { id: "s2i1b1", text: "Led delivery of a core-banking integration programme across 4 teams" },
          { id: "s2i1b2", text: "Introduced Scrum and quarterly planning for 25 engineers" },
          { id: "s2i1b3", text: "Coordinated vendors and the security/compliance review process" },
        ] },
        { id: "s2i2", title: "Business Analyst", organization: `Demo Telco ${DEMO}`, startDate: "2015-06", endDate: "2019-01", bullets: [
          { id: "s2i2b1", text: "Gathered and documented requirements for billing systems" },
          { id: "s2i2b2", text: "Prepared UAT scenarios with business stakeholders" },
        ] },
      ],
    },
    { id: "s3", type: "skills", title: "Skills", text: "Project management, Scrum, Stakeholder management, Business analysis, Jira, SQL, Vendor management", items: [] },
    { id: "s4", type: "languages", title: "Languages", text: "Polish – native; English – C1", items: [] },
  ],
};

const SKILLS: { name: string; category: string; status: string; source: string; evidence: string; years?: number }[] = [
  { name: "Project management", category: "management", status: "document", source: "document", evidence: "IT Project Manager at Demo Bank since 2019", years: 6 },
  { name: "Scrum", category: "methodology", status: "document", source: "document", evidence: "Introduced Scrum for 25 engineers" },
  { name: "Stakeholder management", category: "soft", status: "document", source: "document", evidence: "Listed in CV skills" },
  { name: "Business analysis", category: "business", status: "document", source: "document", evidence: "Business Analyst at Demo Telco 2015–2019", years: 4 },
  { name: "Jira", category: "tool", status: "document", source: "document", evidence: "Listed in CV skills" },
  { name: "SQL", category: "technical", status: "confirmed", source: "user_answer", evidence: "Confirmed by the user: reporting queries in billing projects" },
  { name: "Vendor management", category: "management", status: "document", source: "document", evidence: "Coordinated vendors at Demo Bank" },
  { name: "Banking domain", category: "domain", status: "document", source: "document", evidence: "6 years at Demo Bank" },
  { name: "Budget management", category: "management", status: "inferred", source: "ai_inference", evidence: "Likely, given programme scope – not stated in CV" },
  { name: "SAFe", category: "methodology", status: "unconfirmed", source: "ai_inference", evidence: "Asked in a gap question, not answered yet" },
  { name: "Kubernetes", category: "technical", status: "rejected", source: "user_answer", evidence: "User answered: no hands-on experience" },
];

type DemoJob = { posting: Omit<NormalizedJob, "raw" | "expiresAt" | "language" | "companyLogoUrl" | "country">; status: "new" | "pending_review" | "accepted" | "rejected"; facts?: ExtractedJobFacts; reqs?: RequirementAssessment[]; summary?: string; category?: string };

const req = (id: string, text: string, skillName: string, importance: "must" | "nice", dimension: RequirementAssessment["dimension"], category: RequirementAssessment["category"], evidence: string, question: string | null = null, cvSuggestion: string | null = null): RequirementAssessment =>
  ({ id, text, skillName, importance, dimension, category, evidence, profileRefs: [], confidence: category === "confirmation_required" ? 0.5 : 0.85, cvSuggestion, question });

const facts = (p: Partial<ExtractedJobFacts>): ExtractedJobFacts => ({ roleFamily: "Project management", seniority: "senior", candidateSeniority: "manager", responsibilityScope: "Delivery of IT projects", managesPeople: false, industry: "Banking", workModel: "hybrid", locations: ["Warszawa"], contractTypes: ["b2b"], salary: null, languages: [{ language: "English", level: "B2", required: true }], adLanguage: "en", ...p });

const DESC = (title: string, extra: string) => `DEMO DATA – fictional job offer generated for demonstration. ${title}. ${extra} We offer a hybrid model in Warsaw, B2B or employment contract, private healthcare and a training budget.`;

const JOBS: DemoJob[] = [
  {
    status: "pending_review", category: "IT Project Management",
    posting: { externalId: "demo-1", sourceType: "demo", url: null, title: "Senior IT Project Manager – Core Banking", companyName: `Demo Finance ${DEMO}`, locationText: "Warszawa", city: "warszawa", workModel: "hybrid", contractTypes: ["b2b", "uop"], salaryMin: 22000, salaryMax: 28000, salaryCurrency: "PLN", salaryPeriod: "month", salaryIsEstimate: false, descriptionText: DESC("Senior IT Project Manager – Core Banking", "You will lead core-banking integration projects, manage vendors and report to the steering committee. Requirements: 5+ years of IT project management, banking experience, Scrum, stakeholder management, budget ownership, SAFe is a plus, English B2."), publishedAt: new Date(Date.now() - 2 * 86400_000) },
    facts: facts({ salary: { min: 22000, max: 28000, currency: "PLN", period: "month" }, contractTypes: ["b2b", "uop"] }),
    summary: "Strong fit: banking integration delivery matches your Demo Bank programme. Budget ownership and SAFe need confirmation.",
    reqs: [
      req("r1", "5+ years of IT project management", "Project management", "must", "experience", "fully_matched", "IT Project Manager since 2019 (6 years)"),
      req("r2", "Experience in banking", "Banking domain", "must", "industry", "fully_matched", "6 years at Demo Bank"),
      req("r3", "Scrum / agile delivery", "Scrum", "must", "technical", "fully_matched", "Introduced Scrum for 25 engineers"),
      req("r4", "Budget ownership", "Budget management", "must", "experience", "confirmation_required", "Programme scope suggests it, but the CV does not say so", "Did you own or co-own the programme budget at Demo Bank? If so, roughly what scope?"),
      req("r5", "SAFe", "SAFe", "nice", "technical", "confirmation_required", "Not mentioned", "Have you worked in a SAFe setup (PI planning, ARTs)?"),
      req("r6", "English B2", "English", "must", "language", "fully_matched", "English C1"),
    ],
  },
  {
    status: "pending_review", category: "Delivery Management",
    posting: { externalId: "demo-2", sourceType: "demo", url: null, title: "Delivery Manager (Cloud Platform)", companyName: `Demo Cloud ${DEMO}`, locationText: "Remote (Poland)", city: null, workModel: "remote", contractTypes: ["b2b"], salaryMin: 25000, salaryMax: 32000, salaryCurrency: "PLN", salaryPeriod: "month", salaryIsEstimate: false, descriptionText: DESC("Delivery Manager (Cloud Platform)", "Own delivery of platform teams. Requirements: delivery management, Kubernetes and cloud background, Jira, stakeholder management, SQL nice to have."), publishedAt: new Date(Date.now() - 5 * 86400_000) },
    facts: facts({ roleFamily: "Delivery management", industry: "Software", workModel: "remote", locations: [], salary: { min: 25000, max: 32000, currency: "PLN", period: "month" } }),
    summary: "Partial fit: delivery experience transfers, but Kubernetes is a real gap you confirmed you don't have.",
    reqs: [
      req("r1", "Delivery management of engineering teams", "Delivery management", "must", "experience", "partially_matched", "Project delivery across 4 teams; not titled delivery manager"),
      req("r2", "Kubernetes / cloud platform background", "Kubernetes", "must", "technical", "actual_gap", "You answered that you have no hands-on Kubernetes experience"),
      req("r3", "Jira", "Jira", "nice", "technical", "fully_matched", "Listed in CV"),
      req("r4", "Stakeholder management", "Stakeholder management", "must", "other", "fully_matched", "Listed in CV"),
      req("r5", "SQL", "SQL", "nice", "technical", "missing_in_cv", "Confirmed by you but missing from the CV", null, "Wrote SQL reporting queries for billing projects"),
    ],
  },
  {
    status: "accepted", category: "Program Management",
    posting: { externalId: "demo-3", sourceType: "demo", url: null, title: "Program Manager – Payments Transformation", companyName: `Demo Payments ${DEMO}`, locationText: "Warszawa", city: "warszawa", workModel: "hybrid", contractTypes: ["uop"], salaryMin: 24000, salaryMax: 30000, salaryCurrency: "PLN", salaryPeriod: "month", salaryIsEstimate: false, descriptionText: DESC("Program Manager – Payments Transformation", "Coordinate a multi-team payments programme. Requirements: programme management, financial services, vendor management, business analysis background, English C1."), publishedAt: new Date(Date.now() - 8 * 86400_000) },
    facts: facts({ roleFamily: "Program management", seniority: "lead", industry: "Payments", salary: { min: 24000, max: 30000, currency: "PLN", period: "month" }, contractTypes: ["uop"] }),
    summary: "Very good fit: multi-team banking programme, vendor coordination and a BA background all match.",
    reqs: [
      req("r1", "Programme management across several teams", "Program management", "must", "experience", "fully_matched", "Core-banking programme across 4 teams"),
      req("r2", "Financial services", "Banking domain", "must", "industry", "fully_matched", "Demo Bank"),
      req("r3", "Vendor management", "Vendor management", "must", "experience", "fully_matched", "Coordinated vendors"),
      req("r4", "Business analysis background", "Business analysis", "nice", "experience", "fully_matched", "BA at Demo Telco"),
      req("r5", "English C1", "English", "must", "language", "fully_matched", "C1"),
    ],
  },
  {
    status: "rejected", category: "Project Coordination",
    posting: { externalId: "demo-4", sourceType: "demo", url: null, title: "Junior Project Coordinator", companyName: `Demo Retail ${DEMO}`, locationText: "Kraków", city: "krakow", workModel: "onsite", contractTypes: ["uop"], salaryMin: 7000, salaryMax: 9000, salaryCurrency: "PLN", salaryPeriod: "month", salaryIsEstimate: false, descriptionText: DESC("Junior Project Coordinator", "Support project managers with documentation and meeting notes. Requirements: 1 year of experience, MS Office."), publishedAt: new Date(Date.now() - 12 * 86400_000) },
    facts: facts({ roleFamily: "Project coordination", seniority: "junior", industry: "Retail", workModel: "onsite", locations: ["Kraków"], salary: { min: 7000, max: 9000, currency: "PLN", period: "month" }, contractTypes: ["uop"] }),
    summary: "Career regression: junior coordination role well below your level, on-site in another city.",
    reqs: [
      req("r1", "1 year of project experience", "Project management", "must", "experience", "fully_matched", "9 years"),
      req("r2", "MS Office", "MS Office", "must", "technical", "missing_in_cv", "Very likely, but not in the CV"),
    ],
  },
  {
    status: "new",
    posting: { externalId: "demo-5", sourceType: "demo", url: null, title: "IT Project Manager – Insurance Systems", companyName: `Demo Insurance ${DEMO}`, locationText: "Warszawa", city: "warszawa", workModel: "hybrid", contractTypes: ["b2b"], salaryMin: null, salaryMax: null, salaryCurrency: null, salaryPeriod: null, salaryIsEstimate: false, descriptionText: DESC("IT Project Manager – Insurance Systems", "Lead policy-administration system projects."), publishedAt: new Date(Date.now() - 1 * 86400_000) },
  },
];

const PREF_JOB = (p: DemoJob["posting"]) => ({ workModel: p.workModel, city: p.city, salaryMin: p.salaryMin, salaryMax: p.salaryMax, salaryCurrency: p.salaryCurrency, salaryPeriod: p.salaryPeriod, contractTypes: p.contractTypes, descriptionLength: p.descriptionText.length });

async function main() {
  const { values } = parseArgs({ options: { email: { type: "string", default: "demo@example.com" } } });
  await runMigrations();
  let user = await db().query.users.findFirst({ where: eq(schema.users.email, values.email!.toLowerCase()) });
  if (!user) {
    let password = process.env.CIP_PASSWORD;
    if (!password) {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      password = await rl.question(`Password for the demo account ${values.email} (min. 10 characters): `);
      rl.close();
    }
    user = await createUser(values.email!, password, "Anna Demo (DEMO)");
  }
  const userId = user.id;
  const existing = await db().select({ id: schema.documents.id }).from(schema.documents).where(eq(schema.documents.userId, userId)).limit(1);
  if (existing.length) throw new Error("This account already has documents – demo data is only seeded into an empty account.");

  const [doc] = await db().insert(schema.documents).values({ userId, kind: "cv", filename: "DEMO-cv-anna-demo.txt", mimeType: "text/plain", sizeBytes: CV_TEXT.length, contentHash: contentHash({ title: "demo-cv", descriptionText: CV_TEXT, salaryMin: null, salaryMax: null }), original: Buffer.from(CV_TEXT), extractedText: CV_TEXT, language: "en", isPrimary: true, analyzedAt: new Date(), isDemo: true }).returning();
  await db().insert(schema.careerProfiles).values({ userId, headline: "IT Project Manager – banking & telecom (DEMO)", summary: "DEMO DATA. IT project manager with 9 years of experience in banking and telecommunications.", yearsOfExperience: 9, seniority: "manager", industries: ["Banking", "Telecommunications"], transferableSkills: ["Requirements engineering", "Vendor negotiation"], version: 1, isDemo: true }).onConflictDoNothing();
  await db().insert(schema.profileEntries).values([
    { userId, type: "experience", sourceDocumentId: doc.id, sortOrder: 0, data: { kind: "experience", company: `Demo Bank S.A. ${DEMO}`, title: "IT Project Manager", startDate: "2019-02", endDate: null, responsibilities: ["Led delivery of a core-banking integration programme across 4 teams", "Coordinated vendors and the security/compliance review process"], achievements: ["Introduced Scrum and quarterly planning for 25 engineers"], technologies: ["Jira", "SQL"], industries: ["Banking"] } },
    { userId, type: "experience", sourceDocumentId: doc.id, sortOrder: 1, data: { kind: "experience", company: `Demo Telco ${DEMO}`, title: "Business Analyst", startDate: "2015-06", endDate: "2019-01", responsibilities: ["Gathered and documented requirements for billing systems", "Prepared UAT scenarios with business stakeholders"], achievements: [], technologies: [], industries: ["Telecommunications"] } },
    { userId, type: "language", sourceDocumentId: doc.id, sortOrder: 0, data: { kind: "language", language: "Polish", level: "native" } },
    { userId, type: "language", sourceDocumentId: doc.id, sortOrder: 1, data: { kind: "language", language: "English", level: "C1" } },
  ]);
  await db().insert(schema.skills).values(SKILLS.map((s) => ({ userId, name: s.name, normalizedKey: normalizeSkillKey(s.name), category: s.category as never, status: s.status as never, source: s.source as never, sourceRef: s.source === "document" ? doc.id : null, evidence: `${s.evidence} (DEMO)`, years: s.years ?? null, confidence: s.status === "inferred" ? 0.6 : 0.95 })));
  await db().insert(schema.careerPaths).values([
    { userId, title: "Program Manager (financial services)", rationale: "DEMO: natural next step from multi-team banking delivery.", fitScore: 86, searchKeywords: ["program manager", "programme manager banking"] },
    { userId, title: "Delivery Manager", rationale: "DEMO: delivery experience transfers; platform roles may need cloud basics.", fitScore: 72, searchKeywords: ["delivery manager"] },
    { userId, title: "Product Owner (banking)", rationale: "DEMO: stretch path using the business-analysis background.", fitScore: 61, searchKeywords: ["product owner banking"], isStretch: true },
  ]);
  await db().update(schema.searchPreferences).set({ data: PREFS }).where(eq(schema.searchPreferences.userId, userId));
  await db().insert(schema.cvVersions).values({ userId, jobId: null, baseDocumentId: doc.id, versionNumber: 1, language: "en", base: BASE_CV, changes: [], status: "final", createdBy: "ai", isDemo: true });

  // Jobs (through the real ingestion + dedup path), then hand-written analyses scored by the real formula
  await ingestPostings(userId, null, JOBS.map((j) => ({ ...j.posting, companyLogoUrl: null, country: "PL", expiresAt: null, language: "en", raw: { demo: true } })));
  const rows = await db().select().from(schema.jobs).where(eq(schema.jobs.userId, userId));
  await db().update(schema.jobs).set({ isDemo: true }).where(inArray(schema.jobs.id, rows.map((r) => r.id)));
  for (const [i, j] of JOBS.entries()) {
    const row = rows.find((r) => r.title === j.posting.title)!;
    if (!j.reqs || !j.facts) {
      await db().update(schema.jobs).set({ status: j.status, boardPosition: i }).where(eq(schema.jobs.id, row.id));
      continue;
    }
    const s = computeScores({ requirements: j.reqs, facts: j.facts, job: PREF_JOB(j.posting), preferences: PREFS });
    await db().insert(schema.jobAnalyses).values({ userId, jobId: row.id, profileVersion: 1, promptVersion: "demo (no AI call)", model: "demo", requirements: j.reqs, facts: j.facts, scores: s.scores, explanation: s.explanation, overallScore: s.overall, confidence: s.confidence, recommendation: s.recommendation, overqualified: s.overqualified, careerRegression: s.careerRegression, summary: `DEMO: ${j.summary}`, redFlags: [], isDemo: true });
    const questions = j.reqs.filter((r) => r.question && r.category === "confirmation_required");
    for (const q of questions) {
      await db().insert(schema.gapQuestions).values({ userId, jobId: row.id, requirementId: q.id, requirementText: q.text, skillKey: normalizeSkillKey(q.skillName), skillName: q.skillName, gapCategory: q.category, question: q.question!, proposedCvText: q.cvSuggestion }).onConflictDoNothing();
    }
    await db().update(schema.jobs).set({ status: j.status, boardPosition: i, analysisStatus: "done", overallScore: s.overall, personalizedScore: s.overall, category: j.category ?? null, openQuestions: questions.length, cvStatus: j.status === "accepted" ? "ready" : "none" }).where(eq(schema.jobs.id, row.id));
    if (j.status === "rejected") await db().insert(schema.jobFeedback).values({ userId, jobId: row.id, action: "rejected", reasonCode: "seniority_too_low", note: "DEMO" });
    if (j.status === "accepted") {
      await db().insert(schema.jobFeedback).values({ userId, jobId: row.id, action: "accepted", reasonCode: null, note: "DEMO" });
      const changes: CvChange[] = [
        { id: "c1", op: "replace_headline", sectionId: null, itemId: null, bulletId: null, before: "IT Project Manager", after: "IT Project Manager – multi-team banking programmes", order: null, justification: "The offer asks for programme management across several teams; your Demo Bank programme spans 4 teams.", requirementIds: ["r1"], requirementTexts: ["Programme management across several teams"], factRefs: ["Demo Bank – core-banking integration across 4 teams"], status: "proposed", origin: "ai" },
        { id: "c2", op: "reorder_bullets", sectionId: "s2", itemId: "s2i1", bulletId: null, before: null, after: null, order: ["s2i1b3", "s2i1b1", "s2i1b2"], justification: "Vendor management is a must-have requirement, so it moves to the top.", requirementIds: ["r3"], requirementTexts: ["Vendor management"], factRefs: ["Coordinated vendors"], status: "proposed", origin: "ai" },
        { id: "c3", op: "replace_section_text", sectionId: "s1", itemId: null, bulletId: null, before: BASE_CV.sections[0].text!, after: "IT project manager with 9 years of experience in banking and telecommunications, leading multi-team programmes and vendor coordination, with a business-analysis background.", order: null, justification: "Summary aligned with the programme and vendor-management focus of the offer, using only facts from your profile.", requirementIds: ["r1", "r3", "r4"], requirementTexts: ["Programme management", "Vendor management", "Business analysis background"], factRefs: ["9 years", "Coordinated vendors", "BA at Demo Telco"], status: "proposed", origin: "ai" },
      ];
      await db().insert(schema.cvVersions).values({ userId, jobId: row.id, baseDocumentId: doc.id, versionNumber: 1, language: "en", base: BASE_CV, changes, status: "draft", createdBy: "ai", promptVersion: "demo (no AI call)", model: "demo", isDemo: true, rejectedByValidator: [{ change: { op: "add_bullet", after: "Reduced payment processing costs by 30%" }, reason: "Number “30%” does not appear in your profile (DEMO example of the validator)." }] });
    }
  }
  await db().insert(schema.systemEvents).values({ userId, level: "info", component: "seed", event: "demo.seeded", message: "DEMO DATA seeded", context: { jobs: JOBS.length } });
  console.log(`DEMO DATA seeded into ${values.email}. Every demo row is labelled; delete the account to remove it.`);
  void SCORING_FORMULA_VERSION;
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
