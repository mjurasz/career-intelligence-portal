import { z } from "zod";
import { body, route } from "@/lib/api";
import { updateUserProfile } from "@/server/application/user-service";

export const PATCH = route(async (req, { userId }) => updateUserProfile(userId, await body(req, z.object({ displayName: z.string().max(120).nullable().optional(), locale: z.enum(["pl", "en"]).optional() }))));
