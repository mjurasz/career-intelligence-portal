/**
 * AI modules. Each function = one responsibility from the specification, built on the gateway.
 * Business services call these functions; none of them talk to a vendor SDK directly.
 */
import { callStructured } from "./gateway";
import { wrapUntrusted } from "./guard";
import {
  CAREER_PROFILE_ANALYZER,
  CAREER_RECOMMENDATION,
  CV_STRUCTURER,
  CV_TAILORING,
  JOB_CLASSIFICATION,
  JOB_DISCOVERY,
  JOB_MATCHING,
  QUESTION_TRIAGE,
  USER_PREFERENCE,
} from "./prompts";
import {
  CareerPathsSchema,
  CvStructureSchema,
  CvTailoringSchema,
  DiscoveryQueriesSchema,
  JobClassificationSchema,
  JobMatchSchema,
  PreferenceInsightsSchema,
  ProfileAnalysisSchema,
  QuestionTriageSchema,
} from "./prompts/schemas";

/** Career Profile Analyzer – documents → structured profile. */
export function analyzeCareerDocuments(userId: string, documents: { name: string; text: string }[]) {
  return callStructured({ userId }, () => ({
    module: "career_profile_analyzer",
    promptId: CAREER_PROFILE_ANALYZER.id,
    promptVersion: CAREER_PROFILE_ANALYZER.version,
    system: CAREER_PROFILE_ANALYZER.system,
    userContent: `Analyse the following ${documents.length} document(s) and build the profile.\n\n${documents.map((d) => wrapUntrusted(`career_document:${d.name}`, d.text, 60_000)).join("\n\n")}`,
    schema: ProfileAnalysisSchema,
  }));
}

/** Part of the CV Tailoring Engine – plain-text CV → structured editable CV (wording preserved). */
export function structureCv(userId: string, cvText: string) {
  return callStructured({ userId }, () => ({
    module: "career_profile_analyzer",
    promptId: CV_STRUCTURER.id,
    promptVersion: CV_STRUCTURER.version,
    system: CV_STRUCTURER.system,
    userContent: `Convert this CV to the JSON structure.\n\n${wrapUntrusted("cv", cvText, 60_000)}`,
    schema: CvStructureSchema,
  }));
}

/** Career Recommendation Engine – profile → credible career paths. */
export function recommendCareerPaths(userId: string, profileText: string, exampleDomains: string[]) {
  return callStructured({ userId }, () => ({
    module: "career_recommendation",
    promptId: CAREER_RECOMMENDATION.id,
    promptVersion: CAREER_RECOMMENDATION.version,
    system: CAREER_RECOMMENDATION.system,
    cachedContext: profileText,
    userContent: `Example domains the candidate mentioned as a starting point (not a closed list, not a claim of competence): ${exampleDomains.join(", ")}.\nPropose career paths.`,
    schema: CareerPathsSchema,
  }));
}

/** Job Discovery Engine – paths + preferences → search queries for keyword-based sources. */
export function discoverSearchQueries(userId: string, profileSummary: string, paths: string[], preferences: string) {
  return callStructured({ userId, cacheTtlHours: 24 * 7 }, () => ({
    module: "job_discovery",
    promptId: JOB_DISCOVERY.id,
    promptVersion: JOB_DISCOVERY.version,
    system: JOB_DISCOVERY.system,
    userContent: `Candidate summary:\n${profileSummary}\n\nCareer paths: ${paths.join("; ")}\nPreferences: ${preferences}\nMarket: Poland and remote-friendly EU.`,
    schema: DiscoveryQueriesSchema,
  }));
}

/** Job Classification Engine – cheap triage before full matching. */
export function classifyJob(userId: string, profileSummary: string, jobText: string) {
  return callStructured({ userId }, () => ({
    module: "job_classification",
    promptId: JOB_CLASSIFICATION.id,
    promptVersion: JOB_CLASSIFICATION.version,
    system: JOB_CLASSIFICATION.system,
    cachedContext: `CANDIDATE SUMMARY\n${profileSummary}`,
    userContent: wrapUntrusted("job_posting", jobText, 12_000),
    schema: JobClassificationSchema,
  }));
}

/** Job Matching Engine + Skill Gap Analyzer – requirement-level assessment. */
export function matchJob(userId: string, profileText: string, jobText: string) {
  return callStructured({ userId }, () => ({
    module: "job_matching",
    promptId: JOB_MATCHING.id,
    promptVersion: JOB_MATCHING.version,
    system: JOB_MATCHING.system,
    cachedContext: profileText,
    userContent: `Assess the following job offer against the candidate profile.\n\n${wrapUntrusted("job_posting", jobText, 30_000)}`,
    schema: JobMatchSchema,
  }));
}

/** Skill Gap Analyzer – avoid re-asking questions the candidate already answered. */
export function triageQuestions(
  userId: string,
  candidates: { index: number; skill: string; requirement: string; question: string }[],
  answered: { id: string; skill: string; question: string; answer: string | null; status: string }[],
) {
  return callStructured({ userId }, () => ({
    module: "skill_gap",
    promptId: QUESTION_TRIAGE.id,
    promptVersion: QUESTION_TRIAGE.version,
    system: QUESTION_TRIAGE.system,
    userContent: `NEW CANDIDATE QUESTIONS:\n${JSON.stringify(candidates, null, 1)}\n\nPREVIOUSLY ANSWERED:\n${JSON.stringify(answered, null, 1)}`,
    schema: QuestionTriageSchema,
  }));
}

/** CV Tailoring Engine – proposes reviewable change operations. */
export function tailorCv(
  userId: string,
  input: {
    cvJson: string;
    verifiedFacts: string;
    confirmedAnswers: string;
    jobText: string;
    requirements: string;
    targetLanguage: "pl" | "en";
    restrictToSectionId?: string | null;
  },
) {
  return callStructured({ userId, cacheTtlHours: 0 }, () => ({
    module: "cv_tailoring",
    promptId: CV_TAILORING.id,
    promptVersion: CV_TAILORING.version,
    system: CV_TAILORING.system,
    cachedContext: `VERIFIED FACTS\n${input.verifiedFacts}\n\nCONFIRMED ANSWERS\n${input.confirmedAnswers || "-"}`,
    userContent: [
      `targetLanguage: ${input.targetLanguage}`,
      input.restrictToSectionId ? `RESTRICT_TO_SECTION: ${input.restrictToSectionId}` : "RESTRICT_TO_SECTION: none",
      `CV (JSON with ids):\n${input.cvJson}`,
      `JOB REQUIREMENTS (with ids, as assessed):\n${input.requirements}`,
      `JOB AD:\n${wrapUntrusted("job_posting", input.jobText, 20_000)}`,
    ].join("\n\n"),
    schema: CvTailoringSchema,
  }));
}

/** User Preference Engine – explain learned preferences and suggest explicit updates. */
export function preferenceInsights(userId: string, history: string, currentPreferences: string) {
  return callStructured({ userId, cacheTtlHours: 24 }, () => ({
    module: "user_preference",
    promptId: USER_PREFERENCE.id,
    promptVersion: USER_PREFERENCE.version,
    system: USER_PREFERENCE.system,
    userContent: `Current explicit preferences:\n${currentPreferences}\n\nFeedback history (most recent first):\n${history}`,
    schema: PreferenceInsightsSchema,
  }));
}
