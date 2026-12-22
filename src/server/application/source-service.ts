/** Job source configuration, synchronisation runs and scheduling. */
import { and, desc, eq, getTableColumns as getTableColumnsOf, lte, or, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/server/infrastructure/db/client";
import { decryptJson, encryptJson } from "@/server/infrastructure/crypto";
import { enqueue, QUEUES } from "@/server/infrastructure/queue";
import { errorMessage, recordEvent } from "@/server/infrastructure/logger";
import { env } from "@/server/config/env";
import { getAdapter, ADAPTERS } from "@/server/integrations/registry";
import { createHttpClient } from "@/server/integrations/http";
import { SourceError } from "@/server/integrations/types";
import { discoverSearchQueries } from "@/server/ai/modules";
import { isAiConfigured } from "@/server/ai/gateway";
import { buildProfileContext } from "./profile-context";
import { getPreferences } from "./preference-service";
import { enqueueAnalysis, ingestPostings, markMissingPostings } from "./job-service";

export const AUTO_PAUSE_AFTER_FAILURES = 5;

export function publicSource(s: typeof schema.jobSources.$inferSelect) {
  const { secretsEncrypted, ...rest } = s;
  return { ...rest, hasSecrets: Boolean(secretsEncrypted) };
}

export async function listSources(userId: string) {
  const rows = await db().select().from(schema.jobSources).where(eq(schema.jobSources.userId, userId)).orderBy(schema.jobSources.createdAt);
  return rows.map(publicSource);
}

export async function createSource(userId: string, input: { type: string; name: string; config: unknown; secrets?: Record<string, string> | null; intervalMinutes?: number; enabled?: boolean }) {
  const adapter = getAdapter(input.type);
  const config = adapter.configSchema.parse(input.config ?? {});
  let secretsEncrypted: string | null = null;
  if (adapter.secretsSchema && input.secrets && Object.values(input.secrets).some(Boolean)) {
    secretsEncrypted = encryptJson(adapter.secretsSchema.parse(input.secrets) as Record<string, unknown>);
  }
  const [row] = await db()
    .insert(schema.jobSources)
    .values({ userId, type: input.type, name: input.name.trim() || adapter.displayName, config: config as Record<string, unknown>, secretsEncrypted, intervalMinutes: Math.max(30, input.intervalMinutes ?? adapter.defaultIntervalMinutes), enabled: input.enabled ?? true, nextRunAt: new Date() })
    .returning();
  return publicSource(row);
}

export async function updateSource(userId: string, sourceId: string, input: { name?: string; config?: unknown; secrets?: Record<string, string> | null; intervalMinutes?: number; enabled?: boolean }) {
  const src = await db().query.jobSources.findFirst({ where: and(eq(schema.jobSources.userId, userId), eq(schema.jobSources.id, sourceId)) });
  if (!src) throw new Error("Source not found");
  const adapter = getAdapter(src.type);
  const patch: Partial<typeof schema.jobSources.$inferInsert> = { updatedAt: new Date() };
  if (input.name != null) patch.name = input.name;
  if (input.config !== undefined) patch.config = adapter.configSchema.parse(input.config) as Record<string, unknown>;
  if (input.secrets && adapter.secretsSchema && Object.values(input.secrets).some(Boolean)) patch.secretsEncrypted = encryptJson(adapter.secretsSchema.parse(input.secrets) as Record<string, unknown>);
  if (input.intervalMinutes != null) patch.intervalMinutes = Math.max(30, input.intervalMinutes);
  if (input.enabled != null) {
    patch.enabled = input.enabled;
    if (input.enabled) {
      patch.consecutiveFailures = 0;
      patch.nextRunAt = new Date();
    }
  }
  const [row] = await db().update(schema.jobSources).set(patch).where(eq(schema.jobSources.id, sourceId)).returning();
  return publicSource(row);
}

export async function deleteSource(userId: string, sourceId: string) {
  await db().delete(schema.jobSources).where(and(eq(schema.jobSources.userId, userId), eq(schema.jobSources.id, sourceId)));
}

export async function listRuns(userId: string, sourceId?: string, limit = 50) {
  const where = sourceId ? and(eq(schema.syncRuns.userId, userId), eq(schema.syncRuns.sourceId, sourceId)) : eq(schema.syncRuns.userId, userId);
  return db().select().from(schema.syncRuns).where(where).orderBy(desc(schema.syncRuns.startedAt)).limit(limit);
}

export async function requestRun(userId: string, sourceId: string, trigger: "manual" | "schedule" = "manual") {
  const src = await db().query.jobSources.findFirst({ where: and(eq(schema.jobSources.userId, userId), eq(schema.jobSources.id, sourceId)) });
  if (!src) throw new Error("Source not found");
  await enqueue(QUEUES.sourceSync, { userId, sourceId, trigger }, { singletonKey: `sync:${sourceId}` });
}

/** "Fetch new offers": queues every enabled source of the user (manual trigger). */
export async function requestRunAll(userId: string) {
  const sources = await db().select({ id: schema.jobSources.id }).from(schema.jobSources).where(and(eq(schema.jobSources.userId, userId), eq(schema.jobSources.enabled, true)));
  for (const s of sources) await enqueue(QUEUES.sourceSync, { userId, sourceId: s.id, trigger: "manual" }, { singletonKey: `sync:${s.id}` });
  return { queued: sources.length };
}

/** Number of source syncs of this user that are queued or running (for the "in progress" state). */
export async function syncStatus(userId: string) {
  let queued = 0;
  try {
    const r = await db().execute(sql`select count(*)::int as n from pgboss.job where name = ${QUEUES.sourceSync} and state in ('created', 'retry', 'active') and data->>'userId' = ${userId}`);
    queued = Number((r.rows[0] as { n: number } | undefined)?.n ?? 0);
  } catch {
    queued = 0; // queue schema not created yet (no job was ever enqueued)
  }
  const [{ running }] = await db().select({ running: sql<number>`count(*)::int` }).from(schema.syncRuns).where(and(eq(schema.syncRuns.userId, userId), eq(schema.syncRuns.status, "running")));
  const settings = await db().query.userSettings.findFirst({ where: eq(schema.userSettings.userId, userId) });
  return { active: Math.max(queued, running), autoSync: settings?.autoSync ?? false, autoAnalyze: settings?.autoAnalyze ?? false };
}

export async function setAutoAnalyze(userId: string, autoAnalyze: boolean) {
  await db().update(schema.userSettings).set({ autoAnalyze, updatedAt: new Date() }).where(eq(schema.userSettings.userId, userId));
  return { autoAnalyze };
}

export async function setAutoSync(userId: string, autoSync: boolean) {
  await db().update(schema.userSettings).set({ autoSync, updatedAt: new Date() }).where(eq(schema.userSettings.userId, userId));
  return { autoSync };
}

/** Search phrases for keyword-based sources: explicit desired roles + career-path keywords (+ AI discovery). */
export async function searchQueriesFor(userId: string): Promise<string[]> {
  const prefs = await getPreferences(userId);
  const paths = await db().select().from(schema.careerPaths).where(and(eq(schema.careerPaths.userId, userId), eq(schema.careerPaths.status, "active"))).orderBy(desc(schema.careerPaths.fitScore));
  const queries = new Set<string>(prefs.desiredRoles);
  for (const p of paths.slice(0, 6)) for (const k of p.searchKeywords.slice(0, 2)) queries.add(k);
  if (queries.size < 4 && isAiConfigured()) {
    const ctx = await buildProfileContext(userId);
    if (ctx.hasProfile) {
      try {
        const { data } = await discoverSearchQueries(userId, ctx.shortSummary, paths.map((p) => p.title), JSON.stringify({ roles: prefs.desiredRoles, locations: prefs.locations, workModels: prefs.workModels }));
        for (const q of data.queries) queries.add(q.keywords);
      } catch {
        /* discovery is optional */
      }
    }
  }
  return [...queries].filter(Boolean).slice(0, 12);
}

/** Executes one synchronisation of a source (called by the worker). */
export async function runSync(userId: string, sourceId: string, trigger: "manual" | "schedule") {
  const src = await db().query.jobSources.findFirst({ where: and(eq(schema.jobSources.userId, userId), eq(schema.jobSources.id, sourceId)) });
  if (!src) return null;
  const adapter = getAdapter(src.type);
  const [run] = await db().insert(schema.syncRuns).values({ userId, sourceId, trigger }).returning();
  const warnings: { message: string; retryable: boolean }[] = [];
  try {
    const config = adapter.configSchema.parse(src.config);
    const secrets = decryptJson(src.secretsEncrypted);
    const http = createHttpClient({ userAgent: env().HTTP_USER_AGENT, minIntervalMs: 1200 });
    const queries = adapter.usesSearchQueries ? await searchQueriesFor(userId) : [];
    const knownExternalIds = adapter.experimental
      ? new Set((await db().select({ id: schema.jobPostings.externalId }).from(schema.jobPostings).where(and(eq(schema.jobPostings.userId, userId), eq(schema.jobPostings.sourceType, adapter.postingType ?? src.type)))).map((r) => r.id))
      : undefined;
    const result = await adapter.fetch({
      config,
      secrets,
      queries,
      since: src.lastRunAt,
      http,
      knownExternalIds,
      userAgent: env().HTTP_USER_AGENT,
      log: (level, message, context) => void recordEvent(level, `source:${src.type}`, "source.log", message, context ?? {}, userId),
    });
    warnings.push(...result.warnings.map((m) => ({ message: m, retryable: false })));
    const stats = await ingestPostings(userId, src.id, result.postings);
    const expired = result.complete ? await markMissingPostings(userId, src.id, new Set(result.postings.map((p) => p.externalId))) : 0;
    await enqueueAnalysis([...stats.newJobIds, ...stats.changedJobIds], userId);
    const status = warnings.length ? "partial" : "success";
    await db().update(schema.syncRuns).set({ status, finishedAt: new Date(), fetched: stats.fetched, created: stats.created, updated: stats.updated, duplicates: stats.duplicates + stats.reposted, expired, errors: warnings }).where(eq(schema.syncRuns.id, run.id));
    await db().update(schema.jobSources).set({ lastRunAt: new Date(), lastStatus: status, lastError: warnings[0]?.message ?? null, consecutiveFailures: 0, nextRunAt: new Date(Date.now() + src.intervalMinutes * 60_000) }).where(eq(schema.jobSources.id, src.id));
    await recordEvent("info", "sync", "source.synced", `${src.name}: ${stats.created} new, ${stats.duplicates} duplicates, ${expired} expired`, { sourceId, ...stats, newJobIds: undefined, changedJobIds: undefined }, userId);
    return { ...stats, expired };
  } catch (err) {
    const retryable = err instanceof SourceError ? err.retryable : true;
    const failures = src.consecutiveFailures + 1;
    const pause = failures >= AUTO_PAUSE_AFTER_FAILURES || !retryable;
    const message = errorMessage(err);
    await db().update(schema.syncRuns).set({ status: "failed", finishedAt: new Date(), errors: [...warnings, { message, retryable }] }).where(eq(schema.syncRuns.id, run.id));
    await db()
      .update(schema.jobSources)
      .set({
        lastRunAt: new Date(),
        lastStatus: "failed",
        lastError: message,
        consecutiveFailures: failures,
        enabled: pause && !retryable ? false : src.enabled,
        // Exponential backoff for transient errors
        nextRunAt: new Date(Date.now() + Math.min(src.intervalMinutes, 15 * 2 ** failures) * 60_000),
      })
      .where(eq(schema.jobSources.id, src.id));
    await recordEvent("error", "sync", "source.failed", `${src.name} failed: ${message}`, { sourceId, retryable, failures }, userId);
    if (retryable && failures < AUTO_PAUSE_AFTER_FAILURES) return null; // retried by schedule
    return null;
  }
}

/**
 * Scheduler tick: enqueue every enabled scheduled source whose next run is due – only for users who
 * turned automatic fetching on (default: off, fetching happens on the "Fetch new offers" button).
 */
export async function enqueueDueSources(now = new Date()) {
  const due = await db()
    .select({ ...getTableColumnsOf(schema.jobSources) })
    .from(schema.jobSources)
    .innerJoin(schema.userSettings, eq(schema.userSettings.userId, schema.jobSources.userId))
    .where(and(eq(schema.jobSources.enabled, true), eq(schema.userSettings.autoSync, true), or(isNull(schema.jobSources.nextRunAt), lte(schema.jobSources.nextRunAt, now))));
  let n = 0;
  for (const s of due) {
    if (!ADAPTERS[s.type]?.scheduled) continue;
    if (s.consecutiveFailures >= AUTO_PAUSE_AFTER_FAILURES) continue;
    await db().update(schema.jobSources).set({ nextRunAt: new Date(now.getTime() + s.intervalMinutes * 60_000) }).where(eq(schema.jobSources.id, s.id));
    await enqueue(QUEUES.sourceSync, { userId: s.userId, sourceId: s.id, trigger: "schedule" }, { singletonKey: `sync:${s.id}` });
    n++;
  }
  return n;
}
