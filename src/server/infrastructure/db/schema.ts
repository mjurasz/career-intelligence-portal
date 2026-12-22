/**
 * Database schema (Drizzle ORM, PostgreSQL).
 *
 * Every domain table carries `user_id` so the single-user MVP can evolve into a multi-tenant SaaS
 * without a data model rewrite. AI outputs are stored as validated JSONB documents together with
 * the prompt version and model that produced them, for auditability.
 */
import {
  bigserial,
  boolean,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type {
  AiSettings,
  CvChange,
  CvDocument,
  DimensionScores,
  ExtractedJobFacts,
  NotificationSettings,
  ProfileEntryData,
  RequirementAssessment,
  SearchPreferences,
  ScoreExplanation,
} from "@/server/domain/types";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => ts("created_at").notNull().defaultNow();
const updatedAt = () => ts("updated_at").notNull().defaultNow();

// ---------------------------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------------------------
export const skillStatus = pgEnum("skill_status", ["confirmed", "document", "inferred", "unconfirmed", "rejected"]);
export const skillSource = pgEnum("skill_source", ["document", "user_answer", "ai_inference", "manual"]);
export const skillCategory = pgEnum("skill_category", [
  "technical",
  "tool",
  "business",
  "management",
  "domain",
  "methodology",
  "soft",
  "language",
]);
export const jobStatus = pgEnum("job_status", ["new", "pending_review", "accepted", "applied", "rejected"]);
export const analysisStatus = pgEnum("analysis_status", ["pending", "filtered_out", "analyzing", "done", "failed", "skipped_budget"]);
export const cvStatus = pgEnum("cv_status", ["none", "queued", "generating", "ready", "failed"]);
export const availabilityStatus = pgEnum("availability_status", ["active", "expired", "unknown", "reposted"]);
export const workModel = pgEnum("work_model", ["remote", "hybrid", "onsite", "unknown"]);
export const questionStatus = pgEnum("question_status", ["open", "confirmed", "rejected", "refined", "skipped"]);
export const runStatus = pgEnum("run_status", ["running", "success", "partial", "failed"]);

// ---------------------------------------------------------------------------------------------
// Identity & settings
// ---------------------------------------------------------------------------------------------
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  displayName: text("display_name"),
  locale: text("locale").notNull().default("pl"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const userSettings = pgTable("user_settings", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  ai: jsonb("ai").$type<AiSettings>().notNull(),
  notifications: jsonb("notifications").$type<NotificationSettings>().notNull(),
  /** When false (default), job sources are fetched only when the user presses "Fetch new offers". */
  autoSync: boolean("auto_sync").notNull().default(false),
  /** Off by default: new offers wait on the board until the user starts AI analysis. */
  autoAnalyze: boolean("auto_analyze").notNull().default(false),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------------------------------------
// Documents & Master Career Profile
// ---------------------------------------------------------------------------------------------
export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull().default("cv"), // cv | linkedin_export | other
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    contentHash: text("content_hash").notNull(),
    original: bytea("original").notNull(), // immutable original file
    extractedText: text("extracted_text").notNull(),
    language: text("language"),
    isPrimary: boolean("is_primary").notNull().default(false),
    linkedinUrl: text("linkedin_url"),
    analyzedAt: ts("analyzed_at"),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("documents_user_hash_uq").on(t.userId, t.contentHash)],
);

export const careerProfiles = pgTable("career_profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  headline: text("headline"),
  summary: text("summary"),
  yearsOfExperience: doublePrecision("years_of_experience"),
  seniority: text("seniority"), // junior | mid | senior | lead | manager | director | executive
  industries: jsonb("industries").$type<string[]>().notNull().default([]),
  transferableSkills: jsonb("transferable_skills").$type<string[]>().notNull().default([]),
  linkedinUrl: text("linkedin_url"),
  /** Monotonic version, bumped on every material profile change; used for cache keys. */
  version: integer("version").notNull().default(1),
  analyzerPromptVersion: text("analyzer_prompt_version"),
  analysisState: text("analysis_state").notNull().default("idle"), // idle | running | failed
  analysisError: text("analysis_error"),
  isDemo: boolean("is_demo").notNull().default(false),
  updatedAt: updatedAt(),
});

/** Experience, education, certification, language, project entries. */
export const profileEntries = pgTable(
  "profile_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(), // experience | education | certification | language | project
    data: jsonb("data").$type<ProfileEntryData>().notNull(),
    sourceDocumentId: uuid("source_document_id").references(() => documents.id, { onDelete: "set null" }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("profile_entries_user_type_idx").on(t.userId, t.type)],
);

/** Skill ledger with provenance: every competence knows where it came from and how sure we are. */
export const skills = pgTable(
  "skills",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    normalizedKey: text("normalized_key").notNull(),
    category: skillCategory("category").notNull().default("technical"),
    status: skillStatus("status").notNull(),
    source: skillSource("source").notNull(),
    sourceRef: text("source_ref"), // document id, question id, job id ...
    evidence: text("evidence"),
    years: doublePrecision("years"),
    lastUsedYear: integer("last_used_year"),
    confidence: doublePrecision("confidence").notNull().default(0.5),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("skills_user_key_uq").on(t.userId, t.normalizedKey)],
);

export const careerPaths = pgTable("career_paths", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  rationale: text("rationale").notNull(),
  fitScore: integer("fit_score").notNull(),
  searchKeywords: jsonb("search_keywords").$type<string[]>().notNull().default([]),
  isStretch: boolean("is_stretch").notNull().default(false),
  status: text("status").notNull().default("active"), // active | dismissed
  createdAt: createdAt(),
});

// ---------------------------------------------------------------------------------------------
// Preferences & learning
// ---------------------------------------------------------------------------------------------
export const searchPreferences = pgTable("search_preferences", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  data: jsonb("data").$type<SearchPreferences>().notNull(),
  updatedAt: updatedAt(),
});

export const learnedPreferences = pgTable(
  "learned_preferences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    dimension: text("dimension").notNull(), // role_family | industry | work_model | seniority | company | keyword | salary_floor
    value: text("value").notNull(),
    weight: doublePrecision("weight").notNull().default(0), // -1 .. +1
    evidenceCount: integer("evidence_count").notNull().default(0),
    source: text("source").notNull().default("learned"), // learned | manual
    locked: boolean("locked").notNull().default(false),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("learned_pref_uq").on(t.userId, t.dimension, t.value)],
);

export const jobFeedback = pgTable("job_feedback", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  jobId: uuid("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
  action: text("action").notNull(), // accepted | rejected
  reasonCode: text("reason_code"),
  note: text("note"),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------------------------------------
// Sources & jobs
// ---------------------------------------------------------------------------------------------
export const jobSources = pgTable("job_sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: text("type").notNull(), // adapter key: adzuna | greenhouse | lever | rss | imap_alerts | manual
  name: text("name").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
  secretsEncrypted: text("secrets_encrypted"), // AES-256-GCM envelope, never returned by the API
  intervalMinutes: integer("interval_minutes").notNull().default(360),
  nextRunAt: ts("next_run_at"),
  lastRunAt: ts("last_run_at"),
  lastStatus: text("last_status"),
  lastError: text("last_error"),
  consecutiveFailures: integer("consecutive_failures").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const syncRuns = pgTable(
  "sync_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    sourceId: uuid("source_id").notNull().references(() => jobSources.id, { onDelete: "cascade" }),
    trigger: text("trigger").notNull(), // schedule | manual
    status: runStatus("status").notNull().default("running"),
    startedAt: ts("started_at").notNull().defaultNow(),
    finishedAt: ts("finished_at"),
    fetched: integer("fetched").notNull().default(0),
    created: integer("created").notNull().default(0),
    updated: integer("updated").notNull().default(0),
    duplicates: integer("duplicates").notNull().default(0),
    expired: integer("expired").notNull().default(0),
    errors: jsonb("errors").$type<{ message: string; retryable: boolean; pageText?: string }[]>().notNull().default([]),
  },
  (t) => [index("sync_runs_source_idx").on(t.sourceId, t.startedAt)],
);

/** Canonical (deduplicated) job offer shown on the board. */
export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    fingerprint: text("fingerprint").notNull(),
    title: text("title").notNull(),
    companyName: text("company_name"),
    companyLogoUrl: text("company_logo_url"),
    locationText: text("location_text"),
    city: text("city"),
    country: text("country"),
    workModel: workModel("work_model").notNull().default("unknown"),
    contractTypes: jsonb("contract_types").$type<string[]>().notNull().default([]),
    salaryMin: numeric("salary_min", { mode: "number" }),
    salaryMax: numeric("salary_max", { mode: "number" }),
    salaryCurrency: text("salary_currency"),
    salaryPeriod: text("salary_period"), // month | year | hour | day
    salaryIsEstimate: boolean("salary_is_estimate").notNull().default(false),
    seniority: text("seniority"),
    language: text("language"), // ad language: pl | en | other
    descriptionText: text("description_text").notNull().default(""),
    contentHash: text("content_hash").notNull(),
    primaryUrl: text("primary_url"),
    primarySource: text("primary_source"),
    publishedAt: ts("published_at"),
    detectedAt: ts("detected_at").notNull().defaultNow(),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
    expiresAt: ts("expires_at"),
    availability: availabilityStatus("availability").notNull().default("active"),
    repostOfJobId: uuid("repost_of_job_id"),
    status: jobStatus("status").notNull().default("new"),
    statusChangedAt: ts("status_changed_at").notNull().defaultNow(),
    boardPosition: doublePrecision("board_position").notNull().default(0),
    /** Set when the user marks the offer as applied; the description is frozen from then on. */
    appliedAt: ts("applied_at"),
    appliedCvVersionId: uuid("applied_cv_version_id"),
    /** Why the full ad text could not be fetched automatically (null when fetched or not attempted). */
    fullTextError: text("full_text_error"),
    analysisStatus: analysisStatus("analysis_status").notNull().default("pending"),
    analysisError: text("analysis_error"),
    /** When AI analysis was requested; a "pending" offer without it waits for the user to start analysis. */
    analysisRequestedAt: ts("analysis_requested_at"),
    cvStatus: cvStatus("cv_status").notNull().default("none"),
    overallScore: integer("overall_score"),
    personalizedScore: integer("personalized_score"),
    openQuestions: integer("open_questions").notNull().default(0),
    category: text("category"), // classification: role family
    isExploration: boolean("is_exploration").notNull().default(false),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("jobs_user_status_idx").on(t.userId, t.status, t.boardPosition),
    index("jobs_user_fp_idx").on(t.userId, t.fingerprint),
    index("jobs_user_detected_idx").on(t.userId, t.detectedAt),
  ],
);

/** One occurrence of an offer at a particular source (a job can be posted on several portals). */
export const jobPostings = pgTable(
  "job_postings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    jobId: uuid("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
    sourceId: uuid("source_id").references(() => jobSources.id, { onDelete: "set null" }),
    sourceType: text("source_type").notNull(),
    externalId: text("external_id").notNull(),
    url: text("url"),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    firstSeenAt: ts("first_seen_at").notNull().defaultNow(),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
    isActive: boolean("is_active").notNull().default(true),
    missedSyncs: integer("missed_syncs").notNull().default(0),
  },
  (t) => [
    uniqueIndex("job_postings_source_ext_uq").on(t.userId, t.sourceType, t.externalId),
    index("job_postings_job_idx").on(t.jobId),
  ],
);

export const jobAnalyses = pgTable(
  "job_analyses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    jobId: uuid("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
    profileVersion: integer("profile_version").notNull(),
    promptVersion: text("prompt_version").notNull(),
    model: text("model").notNull(),
    requirements: jsonb("requirements").$type<RequirementAssessment[]>().notNull(),
    facts: jsonb("facts").$type<ExtractedJobFacts>().notNull(),
    scores: jsonb("scores").$type<DimensionScores>().notNull(),
    explanation: jsonb("explanation").$type<ScoreExplanation>().notNull(),
    overallScore: integer("overall_score").notNull(),
    confidence: integer("confidence").notNull(),
    recommendation: text("recommendation").notNull(), // strong_match | match | consider | weak | not_recommended
    overqualified: boolean("overqualified").notNull().default(false),
    careerRegression: boolean("career_regression").notNull().default(false),
    summary: text("summary").notNull(),
    growthPotential: text("growth_potential"),
    redFlags: jsonb("red_flags").$type<string[]>().notNull().default([]),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("job_analyses_job_idx").on(t.jobId, t.createdAt)],
);

export const gapQuestions = pgTable(
  "gap_questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    requirementId: text("requirement_id"),
    requirementText: text("requirement_text").notNull(),
    skillKey: text("skill_key").notNull(),
    skillName: text("skill_name").notNull(),
    gapCategory: text("gap_category").notNull(), // missing_in_cv | confirmation_required
    question: text("question").notNull(),
    proposedCvText: text("proposed_cv_text"),
    status: questionStatus("status").notNull().default("open"),
    answer: text("answer"),
    answeredAt: ts("answered_at"),
    resultingSkillId: uuid("resulting_skill_id"),
    createdAt: createdAt(),
  },
  (t) => [index("gap_questions_user_key_idx").on(t.userId, t.skillKey)],
);

// ---------------------------------------------------------------------------------------------
// CV versions
// ---------------------------------------------------------------------------------------------
export const cvVersions = pgTable(
  "cv_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "cascade" }), // null = master/base CV
    baseDocumentId: uuid("base_document_id").references(() => documents.id, { onDelete: "set null" }),
    parentVersionId: uuid("parent_version_id"),
    versionNumber: integer("version_number").notNull().default(1),
    language: text("language").notNull(),
    template: text("template").notNull().default("classic"),
    base: jsonb("base").$type<CvDocument>().notNull(), // structured original (never modified)
    changes: jsonb("changes").$type<CvChange[]>().notNull().default([]),
    status: text("status").notNull().default("draft"), // draft | final | superseded
    createdBy: text("created_by").notNull().default("ai"), // ai | user
    promptVersion: text("prompt_version"),
    model: text("model"),
    rejectedByValidator: jsonb("rejected_by_validator").$type<{ change: unknown; reason: string }[]>().notNull().default([]),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("cv_versions_job_idx").on(t.jobId, t.versionNumber)],
);

// ---------------------------------------------------------------------------------------------
// AI accounting, cache, observability
// ---------------------------------------------------------------------------------------------
export const aiCalls = pgTable(
  "ai_calls",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    module: text("module").notNull(),
    promptVersion: text("prompt_version").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    costUsd: doublePrecision("cost_usd").notNull().default(0),
    latencyMs: integer("latency_ms").notNull().default(0),
    status: text("status").notNull(), // ok | cached | error | refused | budget_blocked
    errorCode: text("error_code"),
    createdAt: createdAt(),
  },
  (t) => [index("ai_calls_user_created_idx").on(t.userId, t.createdAt)],
);

export const aiCache = pgTable("ai_cache", {
  key: text("key").primaryKey(),
  module: text("module").notNull(),
  response: jsonb("response").notNull(),
  createdAt: createdAt(),
  expiresAt: ts("expires_at").notNull(),
});

export const systemEvents = pgTable(
  "system_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: uuid("user_id"),
    level: text("level").notNull(), // debug | info | warn | error
    component: text("component").notNull(),
    event: text("event").notNull(),
    message: text("message").notNull(),
    context: jsonb("context").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index("system_events_created_idx").on(t.createdAt)],
);

export const marketSnapshots = pgTable(
  "market_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    day: text("day").notNull(), // YYYY-MM-DD
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("market_snapshots_day_uq").on(t.userId, t.day)],
);

export const notifications = pgTable("notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // high_match | digest
  dedupeKey: text("dedupe_key").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  sentAt: ts("sent_at"),
  error: text("error"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("notifications_dedupe_uq").on(t.userId, t.dedupeKey)]);

