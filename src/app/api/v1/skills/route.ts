import { z } from "zod";
import { body, route } from "@/lib/api";
import { upsertSkill } from "@/server/application/profile-service";
import { SKILL_CATEGORIES, SKILL_STATUSES } from "@/server/domain/types";

export const POST = route(async (req, { userId }) => {
  const b = await body(req, z.object({ name: z.string().min(1).max(120), category: z.enum(SKILL_CATEGORIES).default("technical"), status: z.enum(SKILL_STATUSES).default("confirmed"), evidence: z.string().max(1000).nullable().optional(), years: z.number().min(0).max(60).nullable().optional() }));
  return upsertSkill(userId, { ...b, source: "manual" });
});
