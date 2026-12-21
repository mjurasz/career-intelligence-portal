import { z } from "zod";
import { body, route } from "@/lib/api";
import { changePassword } from "@/server/application/user-service";

export const POST = route(async (req, { userId }) => {
  const b = await body(req, z.object({ current: z.string(), next: z.string().min(10) }));
  return changePassword(userId, b.current, b.next);
});
