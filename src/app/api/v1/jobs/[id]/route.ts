import { z } from "zod";
import { body, route, HttpError } from "@/lib/api";
import { deleteJob, getJobDetail, moveJob } from "@/server/application/job-service";
import { JOB_STATUSES, REJECTION_REASONS } from "@/server/domain/types";

export const GET = route<{ id: string }>(async (_req, { userId, params }) => {
  const d = await getJobDetail(userId, params.id);
  if (!d) throw new HttpError(404, "Job not found");
  return d;
});
export const PATCH = route<{ id: string }>(async (req, { userId, params }) => {
  const b = await body(req, z.object({ status: z.enum(JOB_STATUSES), position: z.number().optional(), reasonCode: z.enum(REJECTION_REASONS).nullable().optional(), note: z.string().max(1000).nullable().optional() }));
  return moveJob(userId, params.id, b);
});
export const DELETE = route<{ id: string }>(async (_req, { userId, params }) => deleteJob(userId, params.id));
