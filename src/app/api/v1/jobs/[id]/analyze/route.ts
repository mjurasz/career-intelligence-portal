import { eq } from "drizzle-orm";
import { route } from "@/lib/api";
import { db, schema } from "@/server/infrastructure/db/client";
import { enqueue, QUEUES } from "@/server/infrastructure/queue";

export const POST = route<{ id: string }>(async (_req, { userId, params }) => {
  await db().update(schema.jobs).set({ analysisStatus: "pending", analysisError: null }).where(eq(schema.jobs.id, params.id));
  // force: a user-requested re-analysis bypasses the prefilter
  await enqueue(QUEUES.jobAnalyze, { userId, jobId: params.id, force: true }, { singletonKey: `analyze:${params.id}` });
  return { queued: true };
});
