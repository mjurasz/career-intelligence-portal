import { route } from "@/lib/api";
import { requestRunAll } from "@/server/application/source-service";

/** "Fetch new offers": queue a manual sync of every enabled source. */
export const POST = route(async (_req, { userId }) => requestRunAll(userId));
