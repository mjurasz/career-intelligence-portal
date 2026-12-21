import { z } from "zod";
import { body, route } from "@/lib/api";
import { setLinkedinUrl } from "@/server/application/profile-service";

export const PUT = route(async (req, { userId }) => setLinkedinUrl(userId, (await body(req, z.object({ url: z.string().nullable() }))).url || null));
