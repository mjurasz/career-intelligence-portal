import { z } from "zod";
import { body, route } from "@/lib/api";
import { snapshotVersion } from "@/server/application/cv-service";

export const POST = route<{ id: string }>(async (req, { userId, params }) => {
  const { status } = await body(req, z.object({ status: z.enum(["draft", "final"]).default("draft") }));
  const v = await snapshotVersion(userId, params.id, status);
  return { id: v.id };
});
