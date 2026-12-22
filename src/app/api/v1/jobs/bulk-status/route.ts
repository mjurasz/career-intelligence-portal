import { z } from "zod";
import { body, route } from "@/lib/api";
import { moveJobs } from "@/server/application/job-service";
import { JOB_STATUSES, REJECTION_REASONS } from "@/server/domain/types";

/** Bulk status change for selected offers (used for mass rejection on the board). */
export const POST = route(async (req, { userId }) => {
  const b = await body(req, z.object({ ids: z.array(z.string().uuid()).min(1).max(500), status: z.enum(JOB_STATUSES), reasonCode: z.enum(REJECTION_REASONS).nullable().optional(), note: z.string().max(1000).nullable().optional() }));
  return moveJobs(userId, b.ids, b);
});
