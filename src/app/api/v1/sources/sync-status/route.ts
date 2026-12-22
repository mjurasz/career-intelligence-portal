import { z } from "zod";
import { body, route } from "@/lib/api";
import { setAutoSync, syncStatus } from "@/server/application/source-service";

/** Queued/running syncs (drives the "in progress" button state) and the automatic-fetch setting. */
export const GET = route(async (_req, { userId }) => syncStatus(userId));
export const PUT = route(async (req, { userId }) => setAutoSync(userId, (await body(req, z.object({ autoSync: z.boolean() }))).autoSync));
