/** Job ingestion (normalise → dedupe → persist), board operations and manual imports. */
import { and, asc, desc, eq, gte, ilike, inArray, or, sql } from "drizzle-orm";
import { db, schema } from "@/server/infrastructure/db/client";
import { enqueue, QUEUES } from "@/server/infrastructure/queue";
import { recordEvent } from "@/server/infrastructure/logger";
import { env } from "@/server/config/env";
import { contentHash, decideDedup, jobFingerprint, DEDUP_WINDOW_DAYS, EXPIRY_MISSED_SYNCS, type DedupCandidate } from "@/server/domain/dedup";
import { normalizeCompany } from "@/server/domain/text";
import { FULL_TEXT_MIN_CHARS, type JobStatus, type NormalizedJob, type RejectionReason } from "@/server/domain/types";
import { createHttpClient } from "@/server/integrations/http";
import { importJobFromUrl } from "@/server/integrations/url-import";
import { parsePracujPageData, type PracujPageData } from "@/server/integrations/adapters/pracuj";
import { parseAlertEmail } from "@/server/integrations/email-alerts";
import { baseJob, inferContractTypes, inferWorkModel } from "@/server/integrations/normalize";
import { recordFeedback, retractFeedback } from "./preference-service";

export interface IngestStats {
  fetched: number;
  created: number;
  updated: number;
  duplicates: number;
  reposted: number;
  newJobIds: string[];
  changedJobIds: string[];
}

/** Idempotent ingestion of normalised postings from one source. */
export async function ingestPostings(userId: string, sourceId: string | null, postings: NormalizedJob[]): Promise<IngestStats> {
  const stats: IngestStats = { fetched: postings.length, created: 0, updated: 0, duplicates: 0, reposted: 0, newJobIds: [], changedJobIds: [] };
  const since = new Date(Date.now() - DEDUP_WINDOW_DAYS * 2 * 86400_000);

  for (const p of postings) {
    if (!p.title?.trim()) continue;
    const now = new Date();
    const hash = contentHash(p);
    const existingPosting = await db().query.jobPostings.findFirst({
      where: and(eq(schema.jobPostings.userId, userId), eq(schema.jobPostings.sourceType, p.sourceType), eq(schema.jobPostings.externalId, p.externalId)),
    });

    if (existingPosting) {
      // A listing snippet never replaces the full text already read from the offer page.
      const hadSnippet = (existingPosting.raw as Record<string, unknown> | null)?.snippetOnly;
      const downgrade = p.raw.snippetOnly === true && hadSnippet === false;
      await db().update(schema.jobPostings).set({ lastSeenAt: now, isActive: true, missedSyncs: 0, url: p.url ?? existingPosting.url, ...(downgrade ? {} : { raw: p.raw }) }).where(eq(schema.jobPostings.id, existingPosting.id));
      const job = await db().query.jobs.findFirst({ where: eq(schema.jobs.id, existingPosting.jobId) });
      if (job) {
        const patch: Partial<typeof schema.jobs.$inferInsert> = { lastSeenAt: now, updatedAt: now };
        if (job.availability === "expired") patch.availability = "reposted";
        // Content changed (and the new one is richer) → re-analyse
        if (!downgrade && job.status !== "applied" && job.contentHash !== hash && p.descriptionText.length >= job.descriptionText.length * 0.8) {
          Object.assign(patch, jobColumns(p), { contentHash: hash, analysisStatus: job.status === "new" || job.status === "pending_review" ? "pending" : job.analysisStatus });
          stats.changedJobIds.push(job.id);
        } else if (job.status === "applied" && hadSnippet === true && p.raw.snippetOnly === false && p.descriptionText.length > job.descriptionText.length) {
          // Applied with only a summary saved: keep the full text, no re-analysis (no AI cost).
          Object.assign(patch, { descriptionText: p.descriptionText.slice(0, 60_000), fullTextError: null });
        }
        await db().update(schema.jobs).set(patch).where(eq(schema.jobs.id, job.id));
        stats.updated++;
      }
      continue;
    }

    // Candidate canonical jobs for dedup: same fingerprint or same company recently
    const fp = jobFingerprint(p);
    const company = normalizeCompany(p.companyName);
    const candidates = (await db()
      .select({ id: schema.jobs.id, fingerprint: schema.jobs.fingerprint, title: schema.jobs.title, companyName: schema.jobs.companyName, city: schema.jobs.city, workModel: schema.jobs.workModel, lastSeenAt: schema.jobs.lastSeenAt, availability: schema.jobs.availability })
      .from(schema.jobs)
      .where(and(eq(schema.jobs.userId, userId), or(eq(schema.jobs.fingerprint, fp), and(gte(schema.jobs.lastSeenAt, since), company ? ilike(schema.jobs.companyName, `%${(p.companyName ?? "").slice(0, 40).replace(/[%_]/g, "")}%`) : sql`false`))))
      .limit(50)) as DedupCandidate[];
    const decision = decideDedup(p, candidates, now);

    if (decision.kind === "new") {
      const [job] = await db()
        .insert(schema.jobs)
        .values({ userId, fingerprint: fp, contentHash: hash, ...jobColumns(p), primaryUrl: p.url, primarySource: p.sourceType, detectedAt: now, lastSeenAt: now, boardPosition: -now.getTime() / 1000 })
        .returning({ id: schema.jobs.id });
      await insertPosting(userId, job.id, sourceId, p);
      stats.created++;
      stats.newJobIds.push(job.id);
    } else {
      await insertPosting(userId, decision.jobId, sourceId, p);
      const job = await db().query.jobs.findFirst({ where: eq(schema.jobs.id, decision.jobId) });
      const patch: Partial<typeof schema.jobs.$inferInsert> = { lastSeenAt: now, updatedAt: now };
      if (decision.kind === "repost") {
        patch.availability = "reposted";
        stats.reposted++;
      } else stats.duplicates++;
      // Prefer the richer description (e.g. full ad over an e-mail snippet)
      if (job && job.status !== "applied" && p.descriptionText.length > job.descriptionText.length * 1.5) {
        Object.assign(patch, { descriptionText: p.descriptionText, contentHash: hash, analysisStatus: job.status === "new" || job.status === "pending_review" ? "pending" : job.analysisStatus });
        if (!job.salaryMin && p.salaryMin) Object.assign(patch, { salaryMin: p.salaryMin, salaryMax: p.salaryMax, salaryCurrency: p.salaryCurrency, salaryPeriod: p.salaryPeriod });
        stats.changedJobIds.push(job.id);
      }
      await db().update(schema.jobs).set(patch).where(eq(schema.jobs.id, decision.jobId));
    }
  }
  return stats;
}

function jobColumns(p: NormalizedJob) {
  return {
    title: p.title.slice(0, 300),
    companyName: p.companyName,
    companyLogoUrl: p.companyLogoUrl,
    locationText: p.locationText,
    city: p.city,
    country: p.country,
    workModel: p.workModel,
    contractTypes: p.contractTypes,
    salaryMin: p.salaryMin,
    salaryMax: p.salaryMax,
    salaryCurrency: p.salaryCurrency,
    salaryPeriod: p.salaryPeriod,
    salaryIsEstimate: p.salaryIsEstimate,
    language: p.language,
    descriptionText: p.descriptionText.slice(0, 60_000),
    publishedAt: p.publishedAt,
    expiresAt: p.expiresAt,
  };
}

async function insertPosting(userId: string, jobId: string, sourceId: string | null, p: NormalizedJob) {
  await db()
    .insert(schema.jobPostings)
    .values({ userId, jobId, sourceId, sourceType: p.sourceType, externalId: p.externalId, url: p.url, raw: p.raw })
    .onConflictDoNothing();
}

/** After a complete listing sync, postings not returned are counted as missed; repeated misses → expired. */
export async function markMissingPostings(userId: string, sourceId: string, seenExternalIds: Set<string>): Promise<number> {
  const active = await db().select().from(schema.jobPostings).where(and(eq(schema.jobPostings.userId, userId), eq(schema.jobPostings.sourceId, sourceId), eq(schema.jobPostings.isActive, true)));
  let expired = 0;
  for (const posting of active) {
    if (seenExternalIds.has(posting.externalId)) continue;
    const missed = posting.missedSyncs + 1;
    const nowInactive = missed >= EXPIRY_MISSED_SYNCS;
    await db().update(schema.jobPostings).set({ missedSyncs: missed, isActive: !nowInactive }).where(eq(schema.jobPostings.id, posting.id));
    if (nowInactive) {
      const stillActive = await db().query.jobPostings.findFirst({ where: and(eq(schema.jobPostings.jobId, posting.jobId), eq(schema.jobPostings.isActive, true)) });
      if (!stillActive) {
        await db().update(schema.jobs).set({ availability: "expired", updatedAt: new Date() }).where(eq(schema.jobs.id, posting.jobId));
        expired++;
      }
    }
  }
  return expired;
}

const WAITING_ANALYSIS = ["pending", "skipped_budget", "failed"] as const;

/** Starts AI analysis of every offer still waiting for it (not started yet, no profile, AI budget, earlier error). */
export async function analyzePending(userId: string): Promise<number> {
  const rows = await db()
    .select({ id: schema.jobs.id })
    .from(schema.jobs)
    .where(and(eq(schema.jobs.userId, userId), inArray(schema.jobs.analysisStatus, [...WAITING_ANALYSIS])));
  return enqueueAnalysis(rows.map((r) => r.id), userId, { manual: true });
}

/** Starts AI analysis of the offers the user selected on the board (already analysed ones are skipped). */
export async function analyzeSelected(userId: string, jobIds: string[]): Promise<number> {
  return enqueueAnalysis(jobIds, userId, { manual: true });
}

export async function autoAnalyzeEnabled(userId: string): Promise<boolean> {
  const s = await db().query.userSettings.findFirst({ where: eq(schema.userSettings.userId, userId), columns: { autoAnalyze: true } });
  return s?.autoAnalyze ?? false;
}

/**
 * Queues AI analysis. Automatic callers (fetching, imports) only queue when the user turned automatic analysis on;
 * otherwise the offers stay "pending" without a request and wait on the board for the user to start analysis.
 */
export async function enqueueAnalysis(jobIds: string[], userId: string, opts: { manual?: boolean } = {}): Promise<number> {
  if (!jobIds.length) return 0;
  if (!opts.manual && !(await autoAnalyzeEnabled(userId))) {
    await db().update(schema.jobs).set({ analysisRequestedAt: null }).where(and(eq(schema.jobs.userId, userId), inArray(schema.jobs.id, jobIds), eq(schema.jobs.analysisStatus, "pending")));
    return 0;
  }
  const rows = await db()
    .update(schema.jobs)
    .set({ analysisStatus: "pending", analysisRequestedAt: new Date(), analysisError: null })
    .where(and(eq(schema.jobs.userId, userId), inArray(schema.jobs.id, jobIds), inArray(schema.jobs.analysisStatus, [...WAITING_ANALYSIS])))
    .returning({ id: schema.jobs.id });
  for (const { id } of rows) {
    await enqueue(QUEUES.jobAnalyze, { userId, jobId: id }, { singletonKey: `analyze:${id}` });
  }
  return rows.length;
}

// ---------------------------------------------------------------------------------------------
// Board
// ---------------------------------------------------------------------------------------------
export interface BoardFilters {
  q?: string;
  minScore?: number;
  source?: string;
  workModel?: string;
  sort?: "score" | "detected" | "published" | "salary" | "manual";
  includeExpired?: boolean;
}

export async function listBoard(userId: string, f: BoardFilters = {}) {
  const conds = [eq(schema.jobs.userId, userId)];
  if (f.q) {
    const q = `%${f.q.replace(/[%_]/g, "")}%`;
    conds.push(or(ilike(schema.jobs.title, q), ilike(schema.jobs.companyName, q), ilike(schema.jobs.locationText, q))!);
  }
  if (f.minScore) conds.push(gte(schema.jobs.overallScore, f.minScore));
  if (f.source) conds.push(ilike(schema.jobs.primarySource, `${f.source}%`));
  if (f.workModel) conds.push(eq(schema.jobs.workModel, f.workModel as never));
  if (!f.includeExpired) conds.push(or(inArray(schema.jobs.status, ["accepted", "applied", "rejected"]), sql`${schema.jobs.availability} <> 'expired'`)!);
  const order =
    f.sort === "detected" ? [desc(schema.jobs.detectedAt)]
    : f.sort === "published" ? [sql`${schema.jobs.publishedAt} desc nulls last`]
    : f.sort === "salary" ? [sql`${schema.jobs.salaryMax} desc nulls last`]
    : f.sort === "manual" ? [asc(schema.jobs.boardPosition)]
    : [sql`coalesce(${schema.jobs.personalizedScore}, ${schema.jobs.overallScore}, -1) desc`, desc(schema.jobs.detectedAt)];
  const rows = await db()
    .select({
      id: schema.jobs.id, title: schema.jobs.title, companyName: schema.jobs.companyName, companyLogoUrl: schema.jobs.companyLogoUrl, locationText: schema.jobs.locationText,
      workModel: schema.jobs.workModel, salaryMin: schema.jobs.salaryMin, salaryMax: schema.jobs.salaryMax, salaryCurrency: schema.jobs.salaryCurrency, salaryPeriod: schema.jobs.salaryPeriod,
      salaryIsEstimate: schema.jobs.salaryIsEstimate, primarySource: schema.jobs.primarySource, primaryUrl: schema.jobs.primaryUrl, publishedAt: schema.jobs.publishedAt, detectedAt: schema.jobs.detectedAt,
      status: schema.jobs.status, appliedAt: schema.jobs.appliedAt, fullTextError: schema.jobs.fullTextError, descriptionLength: sql<number>`length(${schema.jobs.descriptionText})`, boardPosition: schema.jobs.boardPosition, analysisStatus: schema.jobs.analysisStatus, analysisRequestedAt: schema.jobs.analysisRequestedAt, analysisError: schema.jobs.analysisError, cvStatus: schema.jobs.cvStatus, overallScore: schema.jobs.overallScore,
      personalizedScore: schema.jobs.personalizedScore, openQuestions: schema.jobs.openQuestions, availability: schema.jobs.availability, isExploration: schema.jobs.isExploration, isDemo: schema.jobs.isDemo, category: schema.jobs.category,
      sourceCount: sql<number>`(select count(*)::int from job_postings jp where jp.job_id = "jobs"."id")`,
    })
    .from(schema.jobs)
    .where(and(...conds))
    .orderBy(...order)
    .limit(800);
  return rows;
}
export type BoardJob = Awaited<ReturnType<typeof listBoard>>[number];

export async function getJobDetail(userId: string, jobId: string) {
  const job = await db().query.jobs.findFirst({ where: and(eq(schema.jobs.userId, userId), eq(schema.jobs.id, jobId)) });
  if (!job) return null;
  const [postings, analyses, questions, cvs, feedback] = await Promise.all([
    db().select().from(schema.jobPostings).where(eq(schema.jobPostings.jobId, jobId)).orderBy(asc(schema.jobPostings.firstSeenAt)),
    db().select().from(schema.jobAnalyses).where(eq(schema.jobAnalyses.jobId, jobId)).orderBy(desc(schema.jobAnalyses.createdAt)).limit(5),
    db().select().from(schema.gapQuestions).where(and(eq(schema.gapQuestions.userId, userId), eq(schema.gapQuestions.jobId, jobId))).orderBy(asc(schema.gapQuestions.createdAt)),
    db().select({ id: schema.cvVersions.id, versionNumber: schema.cvVersions.versionNumber, status: schema.cvVersions.status, language: schema.cvVersions.language, createdAt: schema.cvVersions.createdAt, createdBy: schema.cvVersions.createdBy }).from(schema.cvVersions).where(eq(schema.cvVersions.jobId, jobId)).orderBy(desc(schema.cvVersions.versionNumber)),
    db().select().from(schema.jobFeedback).where(eq(schema.jobFeedback.jobId, jobId)).orderBy(desc(schema.jobFeedback.createdAt)),
  ]);
  return { job, postings, analysis: analyses[0] ?? null, previousAnalyses: analyses.slice(1), questions, cvVersions: cvs, feedback };
}

/** Moves several offers at once (e.g. bulk reject). Offers that do not belong to the user are skipped. */
export async function moveJobs(userId: string, jobIds: string[], input: { status: JobStatus; reasonCode?: RejectionReason | null; note?: string | null }) {
  const owned = await db().select({ id: schema.jobs.id }).from(schema.jobs).where(and(eq(schema.jobs.userId, userId), inArray(schema.jobs.id, jobIds)));
  for (const { id } of owned) await moveJob(userId, id, input);
  return { moved: owned.length };
}

export async function moveJob(userId: string, jobId: string, input: { status: JobStatus; position?: number; reasonCode?: RejectionReason | null; note?: string | null }) {
  const job = await db().query.jobs.findFirst({ where: and(eq(schema.jobs.userId, userId), eq(schema.jobs.id, jobId)) });
  if (!job) throw new Error("Job not found");
  const statusChanged = job.status !== input.status;
  const patch: Partial<typeof schema.jobs.$inferInsert> = { status: input.status, updatedAt: new Date() };
  if (input.position != null) patch.boardPosition = input.position;
  if (statusChanged) patch.statusChangedAt = new Date();
  if (statusChanged && input.status === "applied") {
    patch.appliedAt = new Date();
    patch.appliedCvVersionId = await latestCvVersionId(jobId);
  }
  if (statusChanged && job.status === "applied") Object.assign(patch, { appliedAt: null, appliedCvVersionId: null });
  if (statusChanged && input.status === "accepted" && (job.cvStatus === "none" || job.cvStatus === "failed")) patch.cvStatus = "queued";
  await db().update(schema.jobs).set(patch).where(eq(schema.jobs.id, jobId));

  // Moving a card out of Rejected, or out of Accepted/Applied to anywhere but each other, undoes that decision's learning (fixing a mistake).
  if (statusChanged && job.status === "rejected") await retractFeedback(userId, jobId, "rejected");
  if (statusChanged && (job.status === "accepted" || job.status === "applied") && input.status !== "accepted" && input.status !== "applied") await retractFeedback(userId, jobId, "accepted");
  if (statusChanged && ((input.status === "accepted" && job.status !== "applied") || input.status === "rejected")) {
    await recordFeedback(userId, jobId, input.status, input.reasonCode ?? null, input.note ?? null);
  }
  // Applying straight from "new"/"pending review" is a positive signal too (accepting already recorded it).
  if (statusChanged && input.status === "applied" && job.status !== "accepted") {
    await recordFeedback(userId, jobId, "accepted", null, input.note ?? null);
  }
  if (statusChanged && input.status === "applied" && needsFullText(job.descriptionText)) {
    await enqueue(QUEUES.jobFullText, { userId, jobId }, { singletonKey: `fulltext:${jobId}` });
  }
  if (statusChanged && input.status === "accepted" && patch.cvStatus === "queued") {
    await enqueue(QUEUES.cvTailor, { userId, jobId }, { singletonKey: `tailor:${jobId}` });
  }
  if (statusChanged && input.status === "pending_review" && job.analysisStatus !== "done") {
    await enqueueAnalysis([jobId], userId, { manual: true }); // the user moved it here to review it
  }
  return { ...job, ...patch };
}

export function needsFullText(descriptionText: string) {
  return descriptionText.trim().length < FULL_TEXT_MIN_CHARS;
}

async function latestCvVersionId(jobId: string): Promise<string | null> {
  const [v] = await db()
    .select({ id: schema.cvVersions.id })
    .from(schema.cvVersions)
    .where(eq(schema.cvVersions.jobId, jobId))
    .orderBy(sql`case when ${schema.cvVersions.status} = 'final' then 0 else 1 end`, desc(schema.cvVersions.versionNumber))
    .limit(1);
  return v?.id ?? null;
}

/**
 * Tries to fetch the complete ad text for an offer (used when it is marked as applied, so the full content is kept
 * even after the ad disappears). Uses the same polite URL import as manual imports: robots.txt is honoured and
 * browser checks / CAPTCHAs are never bypassed. On failure the reason is stored and the user can paste the text.
 */
export async function fetchFullText(userId: string, jobId: string): Promise<{ ok: boolean; error?: string }> {
  const job = await db().query.jobs.findFirst({ where: and(eq(schema.jobs.userId, userId), eq(schema.jobs.id, jobId)) });
  if (!job) throw new Error("Job not found");
  const postings = await db().select({ url: schema.jobPostings.url }).from(schema.jobPostings).where(eq(schema.jobPostings.jobId, jobId));
  const urls = [...new Set([job.primaryUrl, ...postings.map((p) => p.url)].filter((u): u is string => Boolean(u)))];
  if (!urls.length) {
    await db().update(schema.jobs).set({ fullTextError: "no_url" }).where(eq(schema.jobs.id, jobId));
    return { ok: false, error: "no_url" };
  }
  const http = createHttpClient({ userAgent: env().HTTP_USER_AGENT, minIntervalMs: 1000, maxRetries: 1 });
  let lastError = "";
  for (const url of urls) {
    try {
      const fetched = await importJobFromUrl(http, url, env().HTTP_USER_AGENT);
      const text = fetched.descriptionText.trim();
      if (text.length > job.descriptionText.trim().length) {
        await db().update(schema.jobs).set({ descriptionText: text.slice(0, 60_000), fullTextError: null, updatedAt: new Date() }).where(eq(schema.jobs.id, jobId));
        await recordEvent("info", "jobs", "job.full_text_fetched", "Full offer text fetched", { host: new URL(url).host }, userId);
        return { ok: true };
      }
      lastError = "not_longer";
    } catch (err) {
      lastError = err instanceof Error ? err.message.slice(0, 300) : "fetch_failed";
    }
  }
  await db().update(schema.jobs).set({ fullTextError: lastError || "fetch_failed" }).where(eq(schema.jobs.id, jobId));
  return { ok: false, error: lastError };
}

export async function updateJobDescription(userId: string, jobId: string, descriptionText: string) {
  const job = await db().query.jobs.findFirst({ where: and(eq(schema.jobs.userId, userId), eq(schema.jobs.id, jobId)) });
  if (!job) throw new Error("Job not found");
  if (job.status === "applied") {
    // Keeping the full text of an application: store it, no re-analysis (no AI cost).
    await db().update(schema.jobs).set({ descriptionText: descriptionText.slice(0, 60_000), fullTextError: null, updatedAt: new Date() }).where(eq(schema.jobs.id, jobId));
    return;
  }
  const p = { title: job.title, descriptionText, salaryMin: job.salaryMin, salaryMax: job.salaryMax };
  await db()
    .update(schema.jobs)
    .set({ descriptionText: descriptionText.slice(0, 60_000), contentHash: contentHash(p), analysisStatus: "pending", workModel: job.workModel === "unknown" ? inferWorkModel(descriptionText.slice(0, 3000)) : job.workModel, contractTypes: job.contractTypes.length ? job.contractTypes : inferContractTypes(descriptionText), updatedAt: new Date() })
    .where(eq(schema.jobs.id, jobId));
  await enqueueAnalysis([jobId], userId, { manual: true }); // "Save & re-analyse"
}

export async function deleteJob(userId: string, jobId: string) {
  await db().delete(schema.jobs).where(and(eq(schema.jobs.userId, userId), eq(schema.jobs.id, jobId)));
}

// ---------------------------------------------------------------------------------------------
// Manual imports (URL, pasted text, .eml alert files)
// ---------------------------------------------------------------------------------------------
export async function importFromUrl(userId: string, url: string) {
  const http = createHttpClient({ userAgent: env().HTTP_USER_AGENT, minIntervalMs: 1000, maxRetries: 1 });
  const job = await importJobFromUrl(http, url, env().HTTP_USER_AGENT);
  const stats = await ingestPostings(userId, null, [job]);
  await enqueueAnalysis([...stats.newJobIds, ...stats.changedJobIds], userId);
  await recordEvent("info", "jobs", "job.imported_url", "Job imported from URL", { host: new URL(url).host }, userId);
  return stats;
}

/** Page data of a Pracuj.pl search or offer page the user has open in their own browser. */
export async function importFromPracujPage(userId: string, url: string, data: PracujPageData) {
  const stats = await ingestPostings(userId, null, parsePracujPageData(url, data));
  await enqueueAnalysis([...stats.newJobIds, ...stats.changedJobIds], userId);
  await recordEvent("info", "jobs", "job.imported_browser", `Pracuj.pl browser import: ${stats.created} new of ${stats.fetched}`, { fetched: stats.fetched, created: stats.created, updated: stats.updated }, userId);
  return stats;
}

export async function importFromText(userId: string, input: { title: string; companyName?: string | null; url?: string | null; location?: string | null; text: string }) {
  if (input.text.trim().length < 100) throw new Error("Paste the full job ad text (at least 100 characters)");
  const job = baseJob({
    externalId: `text:${contentHash({ title: input.title, descriptionText: input.text, salaryMin: null, salaryMax: null })}`,
    sourceType: input.url ? `manual:${new URL(input.url).hostname.replace(/^www\./, "")}` : "manual",
    title: input.title.trim(),
    companyName: input.companyName?.trim() || null,
    url: input.url || null,
    locationText: input.location || null,
    city: input.location?.split(",")[0]?.trim() || null,
    workModel: inferWorkModel(input.location, input.text.slice(0, 3000)),
    contractTypes: inferContractTypes(input.text),
    descriptionText: input.text.trim(),
    raw: { pasted: true },
  });
  const stats = await ingestPostings(userId, null, [job]);
  await enqueueAnalysis([...stats.newJobIds, ...stats.changedJobIds], userId);
  return stats;
}

export async function importAlertEmail(userId: string, raw: Buffer) {
  const { simpleParser } = await import("mailparser");
  const parsed = await simpleParser(raw);
  const postings = parseAlertEmail({ subject: parsed.subject, from: parsed.from?.text ?? null, html: typeof parsed.html === "string" ? parsed.html : null, text: parsed.text ?? null, date: parsed.date ?? null });
  const stats = await ingestPostings(userId, null, postings);
  await enqueueAnalysis(stats.newJobIds, userId);
  return stats;
}
