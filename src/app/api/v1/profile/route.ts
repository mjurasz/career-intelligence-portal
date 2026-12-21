import { z } from "zod";
import { body, route } from "@/lib/api";
import { getProfile, updateProfileFields } from "@/server/application/profile-service";

export const GET = route(async (_req, { userId }) => getProfile(userId));
export const PATCH = route(async (req, { userId }) =>
  updateProfileFields(userId, await body(req, z.object({ headline: z.string().max(300).nullable().optional(), summary: z.string().max(5000).nullable().optional(), seniority: z.string().nullable().optional(), industries: z.array(z.string()).optional(), transferableSkills: z.array(z.string()).optional() }))),
);
