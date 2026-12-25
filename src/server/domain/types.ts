/**
 * Core domain types shared by the application, AI and presentation layers.
 * Pure TypeScript – no framework or infrastructure imports allowed here.
 */

export type Locale = "pl" | "en";

export const SKILL_STATUSES = ["confirmed", "document", "inferred", "unconfirmed", "rejected"] as const;
export type SkillStatus = (typeof SKILL_STATUSES)[number];

export const SKILL_SOURCES = ["document", "user_answer", "ai_inference", "manual"] as const;
export type SkillSource = (typeof SKILL_SOURCES)[number];

export const SKILL_CATEGORIES = ["technical", "tool", "business", "management", "domain", "methodology", "soft", "language"] as const;
export type SkillCategory = (typeof SKILL_CATEGORIES)[number];

export const JOB_STATUSES = ["new", "pending_review", "accepted", "applied", "rejected"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** Below this length a stored description is most likely a source snippet, not the full ad. */
export const FULL_TEXT_MIN_CHARS = 1500;

export const WORK_MODELS = ["remote", "hybrid", "onsite", "unknown"] as const;
export type WorkModel = (typeof WORK_MODELS)[number];

export const SENIORITY_LEVELS = ["intern", "junior", "mid", "senior", "lead", "manager", "director", "executive"] as const;
export type Seniority = (typeof SENIORITY_LEVELS)[number];

/** The six gap-analysis categories from the product specification. */
export const GAP_CATEGORIES = [
  "fully_matched",
  "partially_matched",
  "transferable",
  "missing_in_cv",
  "confirmation_required",
  "actual_gap",
] as const;
export type GapCategory = (typeof GAP_CATEGORIES)[number];

export const REQUIREMENT_DIMENSIONS = ["technical", "experience", "business", "industry", "language", "education", "other"] as const;
export type RequirementDimension = (typeof REQUIREMENT_DIMENSIONS)[number];

export const REJECTION_REASONS = [
  "salary_too_low",
  "location",
  "work_model",
  "seniority_too_low",
  "seniority_too_high",
  "role_not_interesting",
  "industry",
  "company",
  "contract_type",
  "skills_mismatch",
  "duplicate",
  "other",
] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

// ---------------------------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------------------------
export interface ExperienceEntry {
  kind: "experience";
  company: string;
  title: string; // the factual job title – never rewritten by AI
  startDate: string | null; // YYYY-MM or YYYY
  endDate: string | null; // null = present
  location?: string | null;
  employmentType?: string | null;
  summary?: string | null;
  responsibilities: string[];
  achievements: string[];
  technologies: string[];
  industries: string[];
  managementScope?: { teamSize?: number | null; budget?: string | null; description?: string | null } | null;
}
export interface EducationEntry {
  kind: "education";
  institution: string;
  degree?: string | null;
  field?: string | null;
  startDate?: string | null;
  endDate?: string | null;
}
export interface CertificationEntry {
  kind: "certification";
  name: string;
  issuer?: string | null;
  date?: string | null;
}
export interface LanguageEntry {
  kind: "language";
  language: string;
  level: string; // CEFR or descriptive
}
export interface ProjectEntry {
  kind: "project";
  name: string;
  role?: string | null;
  description: string;
  technologies: string[];
  relatedCompany?: string | null;
}
export type ProfileEntryData = ExperienceEntry | EducationEntry | CertificationEntry | LanguageEntry | ProjectEntry;

export interface SkillRecord {
  id: string;
  name: string;
  normalizedKey: string;
  category: SkillCategory;
  status: SkillStatus;
  source: SkillSource;
  sourceRef: string | null;
  evidence: string | null;
  years: number | null;
  confidence: number;
}

// ---------------------------------------------------------------------------------------------
// Preferences
// ---------------------------------------------------------------------------------------------
export interface SearchPreferences {
  desiredRoles: string[];
  excludedKeywords: string[];
  requiredKeywords: string[];
  locations: string[]; // cities the user accepts for hybrid / on-site
  homeCity: string | null;
  maxCommuteKm: number | null;
  workModels: WorkModel[]; // accepted models
  minSalaryMonthly: number | null; // normalised to monthly gross in `salaryCurrency`
  salaryCurrency: string;
  contractTypes: string[]; // uop | b2b | uz | uod | any
  seniorityLevels: Seniority[];
  industriesPreferred: string[];
  industriesExcluded: string[];
  languages: string[]; // languages the user works in
  cvLanguage: "auto" | Locale;
  matchThreshold: number; // notify / highlight above
  explorationRate: number; // 0..0.5 share of slots reserved for non-obvious paths
  maxJobAgeDays: number;
}

export const DEFAULT_SEARCH_PREFERENCES: SearchPreferences = {
  desiredRoles: [],
  excludedKeywords: [],
  requiredKeywords: [],
  locations: [],
  homeCity: null,
  maxCommuteKm: null,
  workModels: ["remote", "hybrid"],
  minSalaryMonthly: null,
  salaryCurrency: "PLN",
  contractTypes: ["any"],
  seniorityLevels: ["senior", "lead", "manager", "director"],
  industriesPreferred: [],
  industriesExcluded: [],
  languages: ["pl", "en"],
  cvLanguage: "auto",
  matchThreshold: 75,
  explorationRate: 0.15,
  maxJobAgeDays: 45,
};

export type AiModule =
  | "career_profile_analyzer"
  | "job_discovery"
  | "job_classification"
  | "job_matching"
  | "skill_gap"
  | "cv_tailoring"
  | "career_recommendation"
  | "user_preference";

export interface AiModuleConfig {
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  maxTokens: number;
}

export interface AiSettings {
  enabled: boolean;
  monthlyBudgetUsd: number;
  dailyBudgetUsd: number;
  maxConcurrency: number;
  modules: Record<AiModule, AiModuleConfig>;
  minPrefilterRelevance: number; // jobs scoring below this in classification skip full matching
  redactContactData: boolean;
}

export interface NotificationSettings {
  email: string | null;
  highMatchEnabled: boolean;
  digest: "off" | "daily" | "weekly";
}

// ---------------------------------------------------------------------------------------------
// Jobs & analysis
// ---------------------------------------------------------------------------------------------
export interface NormalizedJob {
  externalId: string;
  sourceType: string;
  url: string | null;
  title: string;
  companyName: string | null;
  companyLogoUrl: string | null;
  locationText: string | null;
  city: string | null;
  country: string | null;
  workModel: WorkModel;
  contractTypes: string[];
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: "month" | "year" | "hour" | "day" | "week" | null;
  salaryIsEstimate: boolean;
  descriptionText: string;
  publishedAt: Date | null;
  expiresAt: Date | null;
  language: string | null;
  raw: Record<string, unknown>;
}

export interface RequirementAssessment {
  id: string; // stable within an analysis, e.g. "r1"
  text: string; // requirement as stated by the employer (quoted/condensed)
  skillName: string; // short competence label used for skill identity and question dedup
  importance: "must" | "nice";
  dimension: RequirementDimension;
  category: GapCategory;
  evidence: string; // why – referencing profile facts
  profileRefs: string[]; // skill names / employers used as evidence
  confidence: number; // 0..1 confidence of this single assessment
  cvSuggestion: string | null; // proposed truthful CV phrasing (missing_in_cv / partially)
  question: string | null; // follow-up question (confirmation_required / missing_in_cv)
}

export interface ExtractedJobFacts {
  roleFamily: string;
  seniority: Seniority | "unknown";
  candidateSeniority: Seniority | "unknown";
  responsibilityScope: string;
  managesPeople: boolean | null;
  industry: string | null;
  workModel: WorkModel;
  locations: string[];
  contractTypes: string[];
  salary: { min: number | null; max: number | null; currency: string | null; period: string | null } | null;
  languages: { language: string; level: string | null; required: boolean }[];
  adLanguage: "pl" | "en" | "other";
}

export interface DimensionScore {
  score: number | null; // null = not assessable (insufficient data) – never treated as 0
  weight: number;
  basis: string; // short human-readable basis for the score
}

export interface DimensionScores {
  technical: DimensionScore;
  experience: DimensionScore;
  seniority: DimensionScore;
  business: DimensionScore;
  preferences: DimensionScore;
}

export interface ScoreExplanation {
  formulaVersion: string;
  overallRaw: number;
  caps: string[]; // knock-out caps applied
  unknowns: string[]; // data that was missing and therefore excluded
  counts: Record<GapCategory, number>;
  personalization: { delta: number; reasons: string[] };
}

// ---------------------------------------------------------------------------------------------
// CV
// ---------------------------------------------------------------------------------------------
export interface CvBullet {
  id: string;
  text: string;
}
export interface CvItem {
  id: string;
  title?: string | null; // job title / degree – immutable for experience items
  organization?: string | null;
  location?: string | null;
  startDate?: string | null; // immutable for experience items
  endDate?: string | null; // immutable for experience items
  text?: string | null;
  bullets: CvBullet[];
}
export type CvSectionType = "summary" | "experience" | "skills" | "education" | "certifications" | "languages" | "projects" | "other";
export interface CvSection {
  id: string;
  type: CvSectionType;
  title: string;
  text?: string | null;
  items: CvItem[];
}
export interface CvDocument {
  language: Locale;
  header: { fullName: string; headline?: string | null; contactLine?: string | null };
  sections: CvSection[];
}

export const CV_CHANGE_OPS = [
  "replace_section_text",
  "replace_bullet",
  "add_bullet",
  "remove_bullet",
  "reorder_bullets",
  "reorder_items",
  "reorder_sections",
  "replace_headline",
] as const;
export type CvChangeOp = (typeof CV_CHANGE_OPS)[number];

export interface CvChange {
  id: string;
  op: CvChangeOp;
  sectionId: string | null;
  itemId: string | null;
  bulletId: string | null;
  before: string | null;
  after: string | null;
  order: string[] | null; // for reorder ops
  justification: string;
  requirementIds: string[];
  requirementTexts: string[];
  factRefs: string[]; // profile facts the change relies on
  status: "proposed" | "accepted" | "rejected";
  origin: "ai" | "user";
}
