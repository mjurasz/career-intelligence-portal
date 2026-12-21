import { eq } from "drizzle-orm";
import { route } from "@/lib/api";
import { db, schema } from "@/server/infrastructure/db/client";
import { enqueue, QUEUES } from "@/server/infrastructure/queue";

export const POST = route<{ id: string }>(async (_req, { userId, params }) => {
  await db().update(schema.jobs).set({ cvStatus: "queued" }).where(eq(schema.jobs.id, params.id));
  await enqueue(QUEUES.cvTailor, { userId, jobId: params.id }, { singletonKey: `tailor:${params.id}` });
  return { queued: true };
});
