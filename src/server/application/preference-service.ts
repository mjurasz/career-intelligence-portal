/** Explicit search preferences, feedback capture and learned preferences. */
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/server/infrastructure/db/client";
import { applySignal, signalsFromFeedback, type LearnedPreference, undoSignal } from "@/server/domain/learning";
import { DEFAULT_SEARCH_PREFERENCES, type RejectionReason, type SearchPreferences } from "@/server/domain/types";

export async function getPreferences(userId: string): Promise<SearchPreferences> {
  const row = await db().query.searchPreferences.findFirst({ where: eq(schema.searchPreferences.userId, userId) });
  return { ...DEFAULT_SEARCH_PREFERENCES, ...(row?.data ?? {}) };
}

export async function savePreferences(userId: string, data: SearchPreferences) {
  await db()
    .insert(schema.searchPreferences)
    .values({ userId, data })
    .onConflictDoUpdate({ target: schema.searchPreferences.userId, set: { data, updatedAt: new Date() } });
}

export async function getLearnedPreferences(userId: string): Promise<(LearnedPreference & { id: string; source: string })[]> {
  const rows = await db().select().from(schema.learnedPreferences).where(eq(schema.learnedPreferences.userId, userId)).orderBy(desc(schema.learnedPreferences.evidenceCount));
  return rows.map((r) => ({ id: r.id, dimension: r.dimension, value: r.value, weight: r.weight, evidenceCount: r.evidenceCount, locked: r.locked, source: r.source }));
}

export async function recordFeedback(userId: string, jobId: string, action: "accepted" | "rejected", reasonCode: RejectionReason | null, note: string | null) {
  const job = await db().query.jobs.findFirst({ where: eq(schema.jobs.id, jobId) });
  if (!job) return;
  await db().insert(schema.jobFeedback).values({ userId, jobId, action, reasonCode, note });
  const [analysis] = await db().select().from(schema.jobAnalyses).where(eq(schema.jobAnalyses.jobId, jobId)).orderBy(desc(schema.jobAnalyses.createdAt)).limit(1);
  const signals = signalsFromFeedback(action, { category: job.category, industry: analysis?.facts.industry ?? null, workModel: job.workModel, seniority: job.seniority, companyName: job.companyName, city: job.city }, reasonCode);
  const current = await getLearnedPreferences(userId);
  for (const s of signals) {
    const cur = current.find((c) => c.dimension === s.dimension && c.value === s.value);
    const next = applySignal(cur, s);
    if (cur?.locked) continue;
    await db()
      .insert(schema.learnedPreferences)
      .values({ userId, dimension: next.dimension, value: next.value, weight: next.weight, evidenceCount: next.evidenceCount })
      .onConflictDoUpdate({ target: [schema.learnedPreferences.userId, schema.learnedPreferences.dimension, schema.learnedPreferences.value], set: { weight: next.weight, evidenceCount: next.evidenceCount, updatedAt: new Date() } });
  }
}

/**
 * Undoes the most recent accept/reject decision for an offer (e.g. a card dragged back out of Rejected by mistake):
 * the feedback row is removed and its learning signals are reversed, so a mistake doesn't skew recommendations.
 */
export async function retractFeedback(userId: string, jobId: string, action: "accepted" | "rejected") {
  const [fb] = await db().select().from(schema.jobFeedback).where(and(eq(schema.jobFeedback.userId, userId), eq(schema.jobFeedback.jobId, jobId), eq(schema.jobFeedback.action, action))).orderBy(desc(schema.jobFeedback.createdAt)).limit(1);
  if (!fb) return;
  const job = await db().query.jobs.findFirst({ where: eq(schema.jobs.id, jobId) });
  await db().delete(schema.jobFeedback).where(eq(schema.jobFeedback.id, fb.id));
  if (!job) return;
  const [analysis] = await db().select().from(schema.jobAnalyses).where(eq(schema.jobAnalyses.jobId, jobId)).orderBy(desc(schema.jobAnalyses.createdAt)).limit(1);
  const signals = signalsFromFeedback(action, { category: job.category, industry: analysis?.facts.industry ?? null, workModel: job.workModel, seniority: job.seniority, companyName: job.companyName, city: job.city }, fb.reasonCode as RejectionReason | null);
  const current = await getLearnedPreferences(userId);
  for (const s of signals) {
    const cur = current.find((c) => c.dimension === s.dimension && c.value === s.value);
    const next = undoSignal(cur, s);
    if (!cur || !next || cur.locked) continue;
    await db().update(schema.learnedPreferences).set({ weight: next.weight, evidenceCount: next.evidenceCount, updatedAt: new Date() }).where(eq(schema.learnedPreferences.id, cur.id));
  }
}

export async function updateLearnedPreference(userId: string, id: string, data: { weight?: number; locked?: boolean }) {
  const patch: Partial<typeof schema.learnedPreferences.$inferInsert> = { updatedAt: new Date() };
  if (data.weight != null) {
    patch.weight = Math.max(-1, Math.min(1, data.weight));
    patch.source = "manual";
  }
  if (data.locked != null) patch.locked = data.locked;
  await db().update(schema.learnedPreferences).set(patch).where(and(eq(schema.learnedPreferences.userId, userId), eq(schema.learnedPreferences.id, id)));
}

export async function deleteLearnedPreference(userId: string, id: string) {
  await db().delete(schema.learnedPreferences).where(and(eq(schema.learnedPreferences.userId, userId), eq(schema.learnedPreferences.id, id)));
}

export async function feedbackHistory(userId: string, limit = 60) {
  return db()
    .select({ action: schema.jobFeedback.action, reasonCode: schema.jobFeedback.reasonCode, note: schema.jobFeedback.note, createdAt: schema.jobFeedback.createdAt, title: schema.jobs.title, company: schema.jobs.companyName, category: schema.jobs.category, workModel: schema.jobs.workModel, score: schema.jobs.overallScore })
    .from(schema.jobFeedback)
    .innerJoin(schema.jobs, eq(schema.jobs.id, schema.jobFeedback.jobId))
    .where(eq(schema.jobFeedback.userId, userId))
    .orderBy(desc(schema.jobFeedback.createdAt))
    .limit(limit);
}
