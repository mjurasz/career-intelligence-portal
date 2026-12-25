/**
 * Job queue on PostgreSQL (pg-boss). Both the web process (enqueue only) and the worker
 * (enqueue + process) use this module.
 */
import { PgBoss } from "pg-boss";
import { env } from "@/server/config/env";

export const QUEUES = {
  sourceSync: "source.sync",
  jobAnalyze: "job.analyze",
  cvTailor: "cv.tailor",
  availability: "job.availability",
  statsSnapshot: "stats.snapshot",
  digest: "digest.send",
  notifyHighMatch: "notify.high-match",
  profileAnalyze: "profile.analyze",
  jobFullText: "job.full-text",
} as const;
export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

const QUEUE_OPTIONS: Record<QueueName, { retryLimit: number; retryDelay: number; expireInSeconds: number }> = {
  [QUEUES.sourceSync]: { retryLimit: 3, retryDelay: 60, expireInSeconds: 900 },
  [QUEUES.jobAnalyze]: { retryLimit: 3, retryDelay: 30, expireInSeconds: 600 },
  [QUEUES.cvTailor]: { retryLimit: 2, retryDelay: 30, expireInSeconds: 900 },
  [QUEUES.availability]: { retryLimit: 1, retryDelay: 300, expireInSeconds: 1800 },
  [QUEUES.statsSnapshot]: { retryLimit: 2, retryDelay: 300, expireInSeconds: 600 },
  [QUEUES.digest]: { retryLimit: 2, retryDelay: 300, expireInSeconds: 600 },
  [QUEUES.notifyHighMatch]: { retryLimit: 3, retryDelay: 120, expireInSeconds: 300 },
  [QUEUES.profileAnalyze]: { retryLimit: 1, retryDelay: 30, expireInSeconds: 1200 },
  [QUEUES.jobFullText]: { retryLimit: 0, retryDelay: 60, expireInSeconds: 300 },
};

const g = globalThis as unknown as { __cipBoss?: Promise<PgBoss> };

export function boss(): Promise<PgBoss> {
  if (!g.__cipBoss) {
    g.__cipBoss = (async () => {
      const b = new PgBoss({ connectionString: env().DATABASE_URL, schema: "pgboss" });
      b.on("error", (err: unknown) => console.error("[queue] error", err instanceof Error ? err.message : err));
      await b.start();
      for (const [name, opts] of Object.entries(QUEUE_OPTIONS)) {
        const existing = await b.getQueue(name);
        if (!existing) await b.createQueue(name, { ...opts, retryBackoff: true });
      }
      return b;
    })().catch((err) => {
      g.__cipBoss = undefined;
      throw err;
    });
  }
  return g.__cipBoss;
}

export async function enqueue(name: QueueName, data: Record<string, unknown>, options: { singletonKey?: string; startAfter?: number; retryLimit?: number } = {}) {
  const b = await boss();
  return b.send(name, data, options);
}

export async function stopQueue() {
  if (g.__cipBoss) {
    const b = await g.__cipBoss;
    await b.stop({ graceful: true });
    g.__cipBoss = undefined;
  }
}
