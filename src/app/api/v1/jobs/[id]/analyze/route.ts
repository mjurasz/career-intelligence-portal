import { and, eq } from "drizzle-orm";
import { route } from "@/lib/api";
import { db, schema } from "@/server/infrastructure/db/client";
import { enqueue, QUEUES } from "@/server/infrastructure/queue";

export const POST = route<{ id: string }>(async (_req, { userId, params }) => {
  const [job] = await db().update(schema.jobs).set({ analysisStatus: "pending", analysisRequestedAt: new Date(), analysisError: null }).where(and(eq(schema.jobs.userId, userId), eq(schema.jobs.id, params.id))).returning({ id: schema.jobs.id });
  if (!job) throw new Error("Job not found");
  // force: a user-requested re-analysis bypasses the prefilter
  await enqueue(QUEUES.jobAnalyze, { userId, jobId: params.id, force: true }, { singletonKey: `analyze:${params.id}` });
  return { queued: true };
});
