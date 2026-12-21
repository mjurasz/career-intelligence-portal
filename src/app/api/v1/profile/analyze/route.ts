import { route, HttpError } from "@/lib/api";
import { enqueue, QUEUES } from "@/server/infrastructure/queue";
import { markAnalysisQueued, listDocuments } from "@/server/application/profile-service";
import { isAiConfigured } from "@/server/ai/gateway";

export const POST = route(async (_req, { userId }) => {
  if (!isAiConfigured()) throw new HttpError(409, "ANTHROPIC_API_KEY is not configured – see AI configuration");
  if (!(await listDocuments(userId)).length) throw new HttpError(400, "Upload at least one document first");
  await markAnalysisQueued(userId);
  await enqueue(QUEUES.profileAnalyze, { userId }, { singletonKey: `profile:${userId}` });
  return { queued: true };
});
