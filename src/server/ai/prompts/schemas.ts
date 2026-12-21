/** Zod schemas for every AI module output. These are the contract between the LLM and the app. */
import { z } from "zod";
import { CV_CHANGE_OPS, GAP_CATEGORIES, REQUIREMENT_DIMENSIONS, SENIORITY_LEVELS, SKILL_CATEGORIES, WORK_MODELS } from "@/server/domain/types";

const seniority = z.enum([...SENIORITY_LEVELS, "unknown"]);

export const ProfileAnalysisSchema = z.object({
  headline: z.string().describe("One-line professional headline based only on documented experience"),
  summary: z.string().describe("3-5 sentence factual professional summary"),
  seniority: seniority,
  yearsOfExperience: z.number().nullable(),
  industries: z.array(z.string()),
  experiences: z.array(
    z.object({
      company: z.string(),
      title: z.string().describe("Exact job title as written in the document"),
      startDate: z.string().nullable().describe("YYYY-MM or YYYY"),
      endDate: z.string().nullable().describe("YYYY-MM, YYYY or null if current"),
      location: z.string().nullable(),
      summary: z.string().nullable(),
      responsibilities: z.array(z.string()),
      achievements: z.array(z.string()).describe("Only achievements stated in the document; keep numbers exactly"),
      technologies: z.array(z.string()),
      industries: z.array(z.string()),
      teamSize: z.number().nullable(),
      managementDescription: z.string().nullable(),
    }),
  ),
  education: z.array(z.object({ institution: z.string(), degree: z.string().nullable(), field: z.string().nullable(), startDate: z.string().nullable(), endDate: z.string().nullable() })),
  certifications: z.array(z.object({ name: z.string(), issuer: z.string().nullable(), date: z.string().nullable() })),
  languages: z.array(z.object({ language: z.string(), level: z.string() })),
  projects: z.array(z.object({ name: z.string(), role: z.string().nullable(), description: z.string(), technologies: z.array(z.string()), relatedCompany: z.string().nullable() })),
  skills: z.array(
    z.object({
      name: z.string(),
      category: z.enum(SKILL_CATEGORIES),
      basis: z.enum(["explicit", "inferred"]).describe("explicit = written in the document; inferred = strongly implied by documented responsibilities"),
      evidence: z.string().describe("Short quote or reference to the document fragment"),
      years: z.number().nullable(),
    }),
  ),
  transferableSkills: z.array(z.object({ name: z.string(), evidence: z.string() })),
  injectionSuspected: z.boolean(),
});
export type ProfileAnalysis = z.infer<typeof ProfileAnalysisSchema>;

const CvBulletOut = z.object({ text: z.string() });
const CvItemOut = z.object({
  title: z.string().nullable(),
  organization: z.string().nullable(),
  location: z.string().nullable(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  text: z.string().nullable(),
  bullets: z.array(CvBulletOut),
});
export const CvStructureSchema = z.object({
  language: z.enum(["pl", "en"]),
  headline: z.string().nullable(),
  sections: z.array(
    z.object({
      type: z.enum(["summary", "experience", "skills", "education", "certifications", "languages", "projects", "other"]),
      title: z.string().describe("Section title exactly as in the document"),
      text: z.string().nullable(),
      items: z.array(CvItemOut),
    }),
  ),
});
export type CvStructure = z.infer<typeof CvStructureSchema>;

export const CareerPathsSchema = z.object({
  paths: z.array(
    z.object({
      title: z.string(),
      rationale: z.string(),
      fitScore: z.number().describe("0-100"),
      searchKeywords: z.array(z.string()),
      isStretch: z.boolean().describe("true if the path requires notable upskilling or a title never held"),
    }),
  ),
});
export type CareerPaths = z.infer<typeof CareerPathsSchema>;

export const DiscoveryQueriesSchema = z.object({
  queries: z.array(z.object({ keywords: z.string(), rationale: z.string() })),
});

export const JobClassificationSchema = z.object({
  isJobAd: z.boolean(),
  roleFamily: z.string().describe("Short role family label in English, e.g. 'Solution Architecture'"),
  relevance: z.number().describe("0-100 rough relevance to the candidate summary"),
  seniority: seniority,
  adLanguage: z.enum(["pl", "en", "other"]),
  workModel: z.enum(WORK_MODELS),
  reason: z.string(),
});
export type JobClassification = z.infer<typeof JobClassificationSchema>;

export const JobMatchSchema = z.object({
  facts: z.object({
    roleFamily: z.string(),
    seniority: seniority,
    candidateSeniority: seniority,
    responsibilityScope: z.string(),
    managesPeople: z.boolean().nullable(),
    industry: z.string().nullable(),
    workModel: z.enum(WORK_MODELS),
    locations: z.array(z.string()),
    contractTypes: z.array(z.string()).describe("Normalised: uop, b2b, uz, uod, other"),
    salary: z.object({ min: z.number().nullable(), max: z.number().nullable(), currency: z.string().nullable(), period: z.string().nullable() }).nullable(),
    languages: z.array(z.object({ language: z.string(), level: z.string().nullable(), required: z.boolean() })),
    adLanguage: z.enum(["pl", "en", "other"]),
  }),
  requirements: z.array(
    z.object({
      text: z.string(),
      skillName: z.string().describe("Short competence name, 1-5 words, e.g. 'Enterprise integration architecture'"),
      importance: z.enum(["must", "nice"]),
      dimension: z.enum(REQUIREMENT_DIMENSIONS),
      category: z.enum(GAP_CATEGORIES),
      evidence: z.string(),
      profileRefs: z.array(z.string()),
      confidence: z.number().describe("0-1"),
      cvSuggestion: z.string().nullable(),
      question: z.string().nullable(),
    }),
  ),
  summary: z.string(),
  growthPotential: z.string(),
  redFlags: z.array(z.string()),
  careerRegression: z.boolean(),
  injectionSuspected: z.boolean(),
});
export type JobMatch = z.infer<typeof JobMatchSchema>;

export const QuestionTriageSchema = z.object({
  decisions: z.array(
    z.object({
      candidateIndex: z.number(),
      decision: z.enum(["ask", "already_answered"]),
      matchedQuestionId: z.string().nullable(),
      reason: z.string(),
    }),
  ),
});

export const CvTailoringSchema = z.object({
  targetLanguage: z.enum(["pl", "en"]),
  changes: z.array(
    z.object({
      op: z.enum(CV_CHANGE_OPS),
      sectionId: z.string().nullable(),
      itemId: z.string().nullable(),
      bulletId: z.string().nullable(),
      after: z.string().nullable(),
      order: z.array(z.string()).nullable(),
      justification: z.string(),
      requirementIds: z.array(z.string()),
      factRefs: z.array(z.string()),
    }),
  ),
  notes: z.string(),
});
export type CvTailoring = z.infer<typeof CvTailoringSchema>;

export const PreferenceInsightsSchema = z.object({
  insights: z.array(z.string()),
  suggestions: z.array(z.object({ field: z.string(), value: z.string(), rationale: z.string() })),
});
