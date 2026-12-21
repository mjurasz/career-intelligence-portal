import { z } from "zod";
import { body, route } from "@/lib/api";
import { deleteSource, updateSource } from "@/server/application/source-service";

export const PATCH = route<{ id: string }>(async (req, { userId, params }) =>
  updateSource(userId, params.id, await body(req, z.object({ name: z.string().max(120).optional(), config: z.unknown().optional(), secrets: z.record(z.string(), z.string()).nullable().optional(), intervalMinutes: z.number().int().min(30).max(10080).optional(), enabled: z.boolean().optional() }))),
);
export const DELETE = route<{ id: string }>(async (_req, { userId, params }) => deleteSource(userId, params.id));
