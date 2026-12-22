import { route } from "@/lib/api";
import { fetchFullText } from "@/server/application/job-service";

/** Fetches the complete ad text from the offer's URL now (robots.txt honoured, no CAPTCHA bypass). */
export const POST = route<{ id: string }>(async (_req, { userId, params }) => fetchFullText(userId, params.id));
