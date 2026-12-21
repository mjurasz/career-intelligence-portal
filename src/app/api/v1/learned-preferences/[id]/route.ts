import { z } from "zod";
import { body, route } from "@/lib/api";
import { deleteLearnedPreference, updateLearnedPreference } from "@/server/application/preference-service";

export const PATCH = route<{ id: string }>(async (req, { userId, params }) => updateLearnedPreference(userId, params.id, await body(req, z.object({ weight: z.number().min(-1).max(1).optional(), locked: z.boolean().optional() }))));
export const DELETE = route<{ id: string }>(async (_req, { userId, params }) => deleteLearnedPreference(userId, params.id));
