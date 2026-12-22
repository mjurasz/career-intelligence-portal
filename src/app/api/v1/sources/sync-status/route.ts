import { z } from "zod";
import { body, route } from "@/lib/api";
import { setAutoAnalyze, setAutoSync, syncStatus } from "@/server/application/source-service";

/** Queued/running syncs (drives the "in progress" button state) and the automatic fetch / analysis settings. */
export const GET = route(async (_req, { userId }) => syncStatus(userId));
export const PUT = route(async (req, { userId }) => {
  const b = await body(req, z.object({ autoSync: z.boolean().optional(), autoAnalyze: z.boolean().optional() }));
  if (b.autoSync != null) await setAutoSync(userId, b.autoSync);
  if (b.autoAnalyze != null) await setAutoAnalyze(userId, b.autoAnalyze);
  return syncStatus(userId);
});
