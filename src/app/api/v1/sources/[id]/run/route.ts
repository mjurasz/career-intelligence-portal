import { route } from "@/lib/api";
import { requestRun } from "@/server/application/source-service";

export const POST = route<{ id: string }>(async (_req, { userId, params }) => {
  await requestRun(userId, params.id, "manual");
  return { queued: true };
});
