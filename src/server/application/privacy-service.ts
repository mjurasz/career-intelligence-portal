/** GDPR: data export (Art. 15/20) and erasure (Art. 17). */
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/infrastructure/db/client";

export async function exportAllData(userId: string) {
  const d = db();
  const by = <T extends { userId: unknown }>(table: T) => table as never;
  void by;
  const [user, settings, documents, profile, entries, skills, paths, prefs, learned, feedback, sources, runs, jobs, postings, analyses, questions, cvs, aiCalls] = await Promise.all([
    d.query.users.findFirst({ where: eq(schema.users.id, userId), columns: { passwordHash: false } }),
    d.query.userSettings.findFirst({ where: eq(schema.userSettings.userId, userId) }),
    d.select({ id: schema.documents.id, filename: schema.documents.filename, kind: schema.documents.kind, createdAt: schema.documents.createdAt, extractedText: schema.documents.extractedText }).from(schema.documents).where(eq(schema.documents.userId, userId)),
    d.query.careerProfiles.findFirst({ where: eq(schema.careerProfiles.userId, userId) }),
    d.select().from(schema.profileEntries).where(eq(schema.profileEntries.userId, userId)),
    d.select().from(schema.skills).where(eq(schema.skills.userId, userId)),
    d.select().from(schema.careerPaths).where(eq(schema.careerPaths.userId, userId)),
    d.query.searchPreferences.findFirst({ where: eq(schema.searchPreferences.userId, userId) }),
    d.select().from(schema.learnedPreferences).where(eq(schema.learnedPreferences.userId, userId)),
    d.select().from(schema.jobFeedback).where(eq(schema.jobFeedback.userId, userId)),
    d.select({ id: schema.jobSources.id, type: schema.jobSources.type, name: schema.jobSources.name, config: schema.jobSources.config, enabled: schema.jobSources.enabled }).from(schema.jobSources).where(eq(schema.jobSources.userId, userId)),
    d.select().from(schema.syncRuns).where(eq(schema.syncRuns.userId, userId)),
    d.select().from(schema.jobs).where(eq(schema.jobs.userId, userId)),
    d.select({ jobId: schema.jobPostings.jobId, sourceType: schema.jobPostings.sourceType, externalId: schema.jobPostings.externalId, url: schema.jobPostings.url, firstSeenAt: schema.jobPostings.firstSeenAt }).from(schema.jobPostings).where(eq(schema.jobPostings.userId, userId)),
    d.select().from(schema.jobAnalyses).where(eq(schema.jobAnalyses.userId, userId)),
    d.select().from(schema.gapQuestions).where(eq(schema.gapQuestions.userId, userId)),
    d.select().from(schema.cvVersions).where(eq(schema.cvVersions.userId, userId)),
    d.select().from(schema.aiCalls).where(eq(schema.aiCalls.userId, userId)),
  ]);
  return { exportedAt: new Date().toISOString(), format: "cip-export-v1", note: "Source credentials are excluded. Original files can be downloaded individually from the Profile page.", user, settings, documents, profile, entries, skills, careerPaths: paths, searchPreferences: prefs, learnedPreferences: learned, feedback, sources, syncRuns: runs, jobs, postings, analyses, questions, cvVersions: cvs, aiCalls };
}

/** Deletes the account and all dependent data (FK cascades), plus logs and cache entries. */
export async function deleteAllData(userId: string) {
  await db().transaction(async (tx) => {
    await tx.delete(schema.systemEvents).where(eq(schema.systemEvents.userId, userId));
    await tx.delete(schema.users).where(eq(schema.users.id, userId));
  });
  // AI cache entries are keyed by content hash and contain derived data – purge all (single-user MVP).
  await db().delete(schema.aiCache);
}

export async function deleteCareerData(userId: string) {
  await db().transaction(async (tx) => {
    for (const t of [schema.cvVersions, schema.gapQuestions, schema.jobAnalyses, schema.jobFeedback, schema.jobPostings, schema.jobs, schema.syncRuns, schema.skills, schema.profileEntries, schema.careerPaths, schema.learnedPreferences, schema.documents, schema.marketSnapshots, schema.notifications]) {
      await tx.delete(t).where(eq((t as typeof schema.jobs).userId, userId));
    }
    await tx.delete(schema.careerProfiles).where(eq(schema.careerProfiles.userId, userId));
  });
  await db().delete(schema.aiCache);
}
