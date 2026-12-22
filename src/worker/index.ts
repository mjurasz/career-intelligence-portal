/**
 * Worker process: executes queued jobs and runs the scheduler. Runs independently of the web UI
 * (start with `npm run worker` or the `worker` service in docker-compose).
 */
import { and, eq, inArray, isNotNull, lt, or } from "drizzle-orm";
import type { Job } from "pg-boss";
import { env } from "@/server/config/env";
import { db, schema, closeDb } from "@/server/infrastructure/db/client";
import { boss, enqueue, QUEUES, stopQueue } from "@/server/infrastructure/queue";
import { errorMessage, logger, recordEvent } from "@/server/infrastructure/logger";
import { runMigrations } from "@/server/infrastructure/db/migrate";
import { closeInterruptedSyncs, runSync, enqueueDueSources } from "@/server/application/source-service";
import { analyzeJob } from "@/server/application/matching-service";
import { tailorForJob } from "@/server/application/cv-service";
import { analyzeProfile } from "@/server/application/profile-service";
import { takeSnapshot } from "@/server/application/insights-service";
import { verifyAvailability } from "@/server/application/availability-service";
import { fetchFullText } from "@/server/application/job-service";
import { notifyHighMatch, sendDigest } from "@/server/application/notification-service";
import { AiError } from "@/server/ai/types";

type Data = { userId: string; jobId?: string; sourceId?: string; trigger?: "manual" | "schedule"; force?: boolean };

function handler(name: string, fn: (d: Data) => Promise<unknown>) {
  return async (jobs: Job<Data>[]) => {
    for (const job of jobs) {
      try {
        await fn(job.data);
      } catch (err) {
        // Non-retryable AI errors are recorded on the entity; don't burn retries on them.
        if (err instanceof AiError && !err.retryable) {
          logger.warn({ queue: name, code: err.code }, "non-retryable AI error");
          continue;
        }
        await recordEvent("error", "worker", `${name}.failed`, errorMessage(err), { queue: name }, job.data.userId);
        throw err;
      }
    }
  };
}

async function allUserIds() {
  return (await db().select({ id: schema.users.id }).from(schema.users)).map((u) => u.id);
}

async function recoverStuckWork() {
  // Analyses interrupted by a restart, or never queued, are re-enqueued (idempotent singleton keys).
  const stuck = await db()
    .select({ id: schema.jobs.id, userId: schema.jobs.userId })
    .from(schema.jobs)
    .where(and(or(eq(schema.jobs.analysisStatus, "analyzing"), and(eq(schema.jobs.analysisStatus, "pending"), isNotNull(schema.jobs.analysisRequestedAt))), lt(schema.jobs.updatedAt, new Date(Date.now() - 10 * 60_000))))
    .limit(500);
  for (const j of stuck) await enqueue(QUEUES.jobAnalyze, { userId: j.userId, jobId: j.id }, { singletonKey: `analyze:${j.id}` });
  const cvStuck = await db().select({ id: schema.jobs.id, userId: schema.jobs.userId }).from(schema.jobs).where(and(eq(schema.jobs.status, "accepted"), inArray(schema.jobs.cvStatus, ["queued", "generating"]), lt(schema.jobs.updatedAt, new Date(Date.now() - 15 * 60_000))));
  for (const j of cvStuck) await enqueue(QUEUES.cvTailor, { userId: j.userId, jobId: j.id }, { singletonKey: `tailor:${j.id}` });
  if (stuck.length || cvStuck.length) logger.info({ analyses: stuck.length, cvs: cvStuck.length }, "re-enqueued stuck work");
}

async function main() {
  env();
  await runMigrations();
  const b = await boss();

  const interrupted = await closeInterruptedSyncs();
  if (interrupted) logger.info({ interrupted }, "closed interrupted source syncs");

  await b.work<Data>(QUEUES.sourceSync, { batchSize: 1 }, handler(QUEUES.sourceSync, (d) => runSync(d.userId, d.sourceId!, d.trigger ?? "schedule")));
  await b.work<Data>(QUEUES.jobAnalyze, { batchSize: 1, localConcurrency: 2 } as never, handler(QUEUES.jobAnalyze, (d) => analyzeJob(d.userId, d.jobId!, { force: Boolean(d.force) })));
  await b.work<Data>(QUEUES.cvTailor, { batchSize: 1 }, handler(QUEUES.cvTailor, (d) => tailorForJob(d.userId, d.jobId!)));
  await b.work<Data>(QUEUES.jobFullText, { batchSize: 1 }, handler(QUEUES.jobFullText, async (d) => { await fetchFullText(d.userId, d.jobId!); }));
  await b.work<Data>(QUEUES.profileAnalyze, { batchSize: 1 }, handler(QUEUES.profileAnalyze, (d) => analyzeProfile(d.userId)));
  await b.work<Data>(QUEUES.notifyHighMatch, { batchSize: 1 }, handler(QUEUES.notifyHighMatch, (d) => notifyHighMatch(d.userId, d.jobId!)));
  await b.work<Data>(QUEUES.availability, { batchSize: 1 }, handler(QUEUES.availability, async () => { for (const id of await allUserIds()) await verifyAvailability(id); }));
  await b.work<Data>(QUEUES.statsSnapshot, { batchSize: 1 }, handler(QUEUES.statsSnapshot, async () => { for (const id of await allUserIds()) await takeSnapshot(id); }));
  await b.work<Data>(QUEUES.digest, { batchSize: 1 }, handler(QUEUES.digest, async () => {
    const all = await db().select().from(schema.userSettings);
    const isMonday = new Date().getDay() === 1;
    for (const s of all) {
      if (s.notifications.digest === "daily") await sendDigest(s.userId, "daily");
      if (s.notifications.digest === "weekly" && isMonday) await sendDigest(s.userId, "weekly");
    }
  }));

  // Cron schedules (server time zone; pg-boss uses UTC unless tz given)
  await b.schedule(QUEUES.availability, "15 2 * * *", {}, { tz: "Europe/Warsaw" } as never);
  await b.schedule(QUEUES.statsSnapshot, "30 3 * * *", {}, { tz: "Europe/Warsaw" } as never);
  await b.schedule(QUEUES.digest, "0 7 * * *", {}, { tz: "Europe/Warsaw" } as never);

  await recoverStuckWork();
  const tickMs = env().SCHEDULER_TICK_SECONDS * 1000;
  const tick = async () => {
    try {
      const n = await enqueueDueSources();
      if (n) logger.info({ n }, "scheduled source syncs enqueued");
    } catch (err) {
      logger.error({ err: errorMessage(err) }, "scheduler tick failed");
    }
  };
  await tick();
  const timer = setInterval(tick, tickMs);
  const recoverTimer = setInterval(() => void recoverStuckWork().catch(() => undefined), 15 * 60_000);
  await recordEvent("info", "worker", "worker.started", "Worker started", { tickSeconds: env().SCHEDULER_TICK_SECONDS });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "worker shutting down");
    clearInterval(timer);
    clearInterval(recoverTimer);
    await stopQueue();
    await closeDb();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((err) => {
  console.error("worker failed to start:", errorMessage(err));
  process.exit(1);
});
