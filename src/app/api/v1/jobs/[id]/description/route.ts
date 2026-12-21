import { z } from "zod";
import { body, route } from "@/lib/api";
import { updateJobDescription } from "@/server/application/job-service";

export const PUT = route<{ id: string }>(async (req, { userId, params }) => updateJobDescription(userId, params.id, (await body(req, z.object({ text: z.string().min(100).max(60000) }))).text));
