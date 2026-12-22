/**
 * Job analysis pipeline: deterministic prefilter → cheap classification → full matching & gap
 * analysis → transparent score computation → gap questions → board update → notification.
 */
import { and, eq, inArray, ne } from "drizzle-orm";
import { db, schema } from "@/server/infrastructure/db/client";
import { enqueue, QUEUES } from "@/server/infrastructure/queue";
import { errorMessage, recordEvent } from "@/server/infrastructure/logger";
import { classifyJob, matchJob, triageQuestions } from "@/server/ai/modules";
import { JOB_MATCHING } from "@/server/ai/prompts";
import { loadAiSettings } from "@/server/ai/gateway";
import { detectInjection } from "@/server/ai/guard";
import { AiError } from "@/server/ai/types";
import { prefilterJob } from "@/server/domain/prefilter";
import { computeScores } from "@/server/domain/scoring";
import { isExplorationCandidate, personalizationDelta } from "@/server/domain/learning";
import { normalizeSkillKey } from "@/server/domain/text";
import type { NormalizedJob, RequirementAssessment } from "@/server/domain/types";
import { buildProfileContext } from "./profile-context";
import { getPreferences, getLearnedPreferences } from "./preference-service";

function jobText(job: typeof schema.jobs.$inferSelect): string {
  const salary = job.salaryMin || job.salaryMax ? `${job.salaryMin ?? "?"}–${job.salaryMax ?? "?"} ${job.salaryCurrency ?? ""} per ${job.salaryPeriod ?? "?"}${job.salaryIsEstimate ? " (estimate by source)" : ""}` : "not stated";
  return [
    `Title: ${job.title}`,
    `Company: ${job.companyName ?? "unknown"}`,
    `Location: ${job.locationText ?? "unknown"}; work model (detected): ${job.workModel}`,
    `Contract (detected): ${job.contractTypes.join(", ") || "unknown"}`,
    `Salary: ${salary}`,
    `Source: ${job.primarySource ?? "unknown"}${job.descriptionText.length < 600 ? " (description may be a snippet – treat missing information as unknown)" : ""}`,
    "",
    job.descriptionText,
  ].join("\n");
}

export async function analyzeJob(userId: string, jobId: string, opts: { force?: boolean } = {}) {
  const job = await db().query.jobs.findFirst({ where: and(eq(schema.jobs.userId, userId), eq(schema.jobs.id, jobId)) });
  if (!job) return { status: "missing" as const };
  if (!opts.force && job.analysisStatus === "done") return { status: "already_done" as const };
  // Not requested (automatic analysis off): a stale queue entry must not spend the AI budget.
  if (!opts.force && job.analysisStatus === "pending" && !job.analysisRequestedAt) return { status: "not_requested" as const };

  const profile = await buildProfileContext(userId);
  if (!profile.hasProfile) {
    await db().update(schema.jobs).set({ analysisStatus: "pending", analysisError: "Build your Master Career Profile first" }).where(eq(schema.jobs.id, jobId));
    return { status: "no_profile" as const };
  }
  const prefs = await getPreferences(userId);
  const settings = await loadAiSettings(userId);

  // 1. Deterministic prefilter (free)
  if (!opts.force) {
    const pf = prefilterJob(job as unknown as NormalizedJob, prefs);
    if (!pf.pass) {
      await db().update(schema.jobs).set({ analysisStatus: "filtered_out", analysisError: pf.reasons.join("; "), updatedAt: new Date() }).where(eq(schema.jobs.id, jobId));
      return { status: "filtered" as const, reasons: pf.reasons };
    }
  }

  await db().update(schema.jobs).set({ analysisStatus: "analyzing", analysisError: null }).where(eq(schema.jobs.id, jobId));
  const text = jobText(job);
  const injection = detectInjection(job.descriptionText);
  if (injection.length) await recordEvent("warn", "ai", "prompt_injection.suspected", "Job ad contains instruction-like text", { jobId, patterns: injection.length }, userId);

  try {
    // 2. Cheap classification / relevance triage
    const { data: cls } = await classifyJob(userId, profile.shortSummary, text);
    if (!opts.force && (!cls.isJobAd || cls.relevance < settings.minPrefilterRelevance)) {
      await db()
        .update(schema.jobs)
        .set({ analysisStatus: "filtered_out", category: cls.roleFamily, analysisError: !cls.isJobAd ? "Not a job ad" : `Low relevance (${Math.round(cls.relevance)}): ${cls.reason}`, updatedAt: new Date() })
        .where(eq(schema.jobs.id, jobId));
      return { status: "filtered" as const, reasons: [cls.reason] };
    }

    // 3. Full matching + gap analysis
    const { data: m, model } = await matchJob(userId, profile.text, text);
    const requirements: RequirementAssessment[] = m.requirements.map((r, i) => ({ ...r, id: `r${i + 1}`, confidence: Math.max(0, Math.min(1, r.confidence)) }));

    const learned = await getLearnedPreferences(userId);
    const objective = computeScores({
      requirements,
      facts: m.facts,
      job: { workModel: job.workModel, city: job.city, salaryMin: job.salaryMin, salaryMax: job.salaryMax, salaryCurrency: job.salaryCurrency, salaryPeriod: job.salaryPeriod, contractTypes: job.contractTypes, descriptionLength: job.descriptionText.length },
      preferences: prefs,
      aiRegressionFlag: m.careerRegression,
    });
    const feedbackJob = { category: m.facts.roleFamily || cls.roleFamily, industry: m.facts.industry, workModel: job.workModel !== "unknown" ? job.workModel : m.facts.workModel, seniority: m.facts.seniority, companyName: job.companyName, city: job.city };
    const exploration = isExplorationCandidate(feedbackJob.category, objective.overall, learned);
    const personalization = personalizationDelta(feedbackJob, learned, exploration);
    objective.explanation.personalization = personalization;
    const personalized = Math.max(0, Math.min(100, objective.overall + personalization.delta));

    const redFlags = [...m.redFlags];
    if (injection.length || m.injectionSuspected) redFlags.push("Possible prompt injection in the ad text – review the assessment critically.");

    await db().insert(schema.jobAnalyses).values({
      userId,
      jobId,
      profileVersion: profile.version,
      promptVersion: `${JOB_MATCHING.id}@${JOB_MATCHING.version}`,
      model,
      requirements,
      facts: m.facts,
      scores: objective.scores,
      explanation: objective.explanation,
      overallScore: objective.overall,
      confidence: objective.confidence,
      recommendation: objective.recommendation,
      overqualified: objective.overqualified,
      careerRegression: objective.careerRegression,
      summary: m.summary,
      growthPotential: m.growthPotential,
      redFlags,
    });

    // 4. Gap questions (deduplicated against earlier answers)
    const openCount = await createGapQuestions(userId, jobId, requirements);

    // 5. Board update – fill gaps in job facts from the analysis
    const f = m.facts;
    await db()
      .update(schema.jobs)
      .set({
        analysisStatus: "done",
        analysisError: null,
        overallScore: objective.overall,
        personalizedScore: personalized,
        openQuestions: openCount,
        category: feedbackJob.category,
        seniority: f.seniority === "unknown" ? job.seniority : f.seniority,
        isExploration: exploration,
        language: f.adLanguage === "other" ? job.language : f.adLanguage,
        workModel: job.workModel === "unknown" ? f.workModel : job.workModel,
        contractTypes: job.contractTypes.length ? job.contractTypes : f.contractTypes,
        ...(job.salaryMin == null && job.salaryMax == null && f.salary && (f.salary.min || f.salary.max)
          ? { salaryMin: f.salary.min, salaryMax: f.salary.max, salaryCurrency: f.salary.currency, salaryPeriod: f.salary.period }
          : {}),
        status: job.status === "new" ? "pending_review" : job.status,
        statusChangedAt: job.status === "new" ? new Date() : job.statusChangedAt,
        updatedAt: new Date(),
      })
      .where(eq(schema.jobs.id, jobId));

    if (objective.overall >= prefs.matchThreshold) {
      await enqueue(QUEUES.notifyHighMatch, { userId, jobId }, { singletonKey: `notify:${jobId}` });
    }
    return { status: "done" as const, overall: objective.overall };
  } catch (err) {
    const budget = err instanceof AiError && (err.code === "budget_exceeded" || err.code === "disabled" || err.code === "not_configured");
    await db()
      .update(schema.jobs)
      .set({ analysisStatus: budget ? "skipped_budget" : "failed", analysisError: errorMessage(err), updatedAt: new Date() })
      .where(eq(schema.jobs.id, jobId));
    if (budget) return { status: "skipped" as const, reason: errorMessage(err) };
    throw err;
  }
}

async function createGapQuestions(userId: string, jobId: string, requirements: RequirementAssessment[]): Promise<number> {
  const candidates = requirements.filter((r) => (r.category === "missing_in_cv" || r.category === "confirmation_required") && r.question);
  if (!candidates.length) return 0;

  const [skillsRows, previous] = await Promise.all([
    db().select().from(schema.skills).where(eq(schema.skills.userId, userId)),
    db().select().from(schema.gapQuestions).where(and(eq(schema.gapQuestions.userId, userId), ne(schema.gapQuestions.status, "skipped"))),
  ]);
  const decided = new Map(skillsRows.filter((s) => s.status === "confirmed" || s.status === "rejected").map((s) => [s.normalizedKey, s]));
  const answered = previous.filter((q) => q.status !== "open");
  const openKeys = new Set(previous.filter((q) => q.status === "open").map((q) => q.skillKey));

  // Deterministic dedup first
  const remaining = candidates
    .map((r) => ({ r, key: normalizeSkillKey(r.skillName) }))
    .filter(({ key }) => key && !decided.has(key) && !answered.some((a) => a.skillKey === key));

  // Semantic dedup with a cheap model only where similar answered questions exist
  let toAsk = remaining;
  const related = (key: string) => answered.filter((a) => a.skillKey.split(" ").some((t) => t.length > 3 && key.includes(t)));
  const withRelated = remaining.filter(({ key }) => related(key).length > 0);
  if (withRelated.length) {
    try {
      const { data } = await triageQuestions(
        userId,
        withRelated.map(({ r }, i) => ({ index: i, skill: r.skillName, requirement: r.text, question: r.question! })),
        withRelated.flatMap(({ key }) => related(key)).slice(0, 30).map((a) => ({ id: a.id, skill: a.skillName, question: a.question, answer: a.answer, status: a.status })),
      );
      const skip = new Set(data.decisions.filter((d) => d.decision === "already_answered").map((d) => withRelated[d.candidateIndex]?.key));
      toAsk = remaining.filter(({ key }) => !skip.has(key));
    } catch {
      // Triage is an optimisation – on failure, ask (better one extra question than a wrong assumption).
    }
  }

  let created = 0;
  for (const { r, key } of toAsk) {
    if (openKeys.has(key)) continue; // already asked for another job and still open
    openKeys.add(key);
    await db().insert(schema.gapQuestions).values({ userId, jobId, requirementId: r.id, requirementText: r.text, skillKey: key, skillName: r.skillName, gapCategory: r.category, question: r.question!, proposedCvText: r.cvSuggestion });
    created++;
  }
  // Count open questions relevant to this job (including ones asked earlier for other jobs)
  const keys = candidates.map((c) => normalizeSkillKey(c.skillName));
  const open = keys.length ? await db().select({ id: schema.gapQuestions.id }).from(schema.gapQuestions).where(and(eq(schema.gapQuestions.userId, userId), eq(schema.gapQuestions.status, "open"), inArray(schema.gapQuestions.skillKey, keys))) : [];
  return Math.max(created, open.length);
}
