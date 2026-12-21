import { route } from "@/lib/api";
import { analyzePending } from "@/server/application/job-service";

/** Queues AI analysis for all offers that are waiting, were skipped for budget, or failed. */
export const POST = route(async (_req, { userId }) => ({ queued: await analyzePending(userId) }));
