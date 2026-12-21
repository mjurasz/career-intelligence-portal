import { z } from "zod";
import { body, route } from "@/lib/api";
import { deleteSkill, setSkillStatus } from "@/server/application/profile-service";
import { SKILL_STATUSES } from "@/server/domain/types";

export const PATCH = route<{ id: string }>(async (req, { userId, params }) => setSkillStatus(userId, params.id, (await body(req, z.object({ status: z.enum(SKILL_STATUSES) }))).status));
export const DELETE = route<{ id: string }>(async (_req, { userId, params }) => deleteSkill(userId, params.id));
