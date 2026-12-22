import { z } from "zod";
import { body, route } from "@/lib/api";
import { analyzeSelected } from "@/server/application/job-service";

/** Starts AI analysis of the selected offers (analysis never starts on its own unless automatic analysis is on). */
export const POST = route(async (req, { userId }) => ({ queued: await analyzeSelected(userId, (await body(req, z.object({ ids: z.array(z.string().uuid()).min(1).max(500) }))).ids) }));
