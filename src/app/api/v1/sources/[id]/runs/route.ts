import { route } from "@/lib/api";
import { listRuns } from "@/server/application/source-service";

export const GET = route<{ id: string }>(async (_req, { userId, params }) => listRuns(userId, params.id));
