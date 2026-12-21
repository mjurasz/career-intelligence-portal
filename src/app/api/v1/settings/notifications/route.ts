import { z } from "zod";
import { body, route } from "@/lib/api";
import { updateNotificationSettings } from "@/server/application/user-service";

export const PUT = route(async (req, { userId }) => updateNotificationSettings(userId, await body(req, z.object({ email: z.string().email().nullable().or(z.literal("").transform(() => null)), highMatchEnabled: z.boolean(), digest: z.enum(["off", "daily", "weekly"]) }))));
