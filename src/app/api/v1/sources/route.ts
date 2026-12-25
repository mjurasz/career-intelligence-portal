import { z } from "zod";
import { body, route } from "@/lib/api";
import { createSource, listSources } from "@/server/application/source-service";
import { ADAPTERS, PORTAL_STATUS } from "@/server/integrations/registry";

export const GET = route(async (_req, { userId }) => ({
  sources: await listSources(userId),
  adapters: Object.values(ADAPTERS).map((a) => ({ type: a.type, displayName: a.displayName, description: a.description, compliance: a.compliance, scheduled: a.scheduled, requiresSecrets: Boolean(a.secretsSchema), defaultIntervalMinutes: a.defaultIntervalMinutes, experimental: Boolean(a.experimental) })),
  portals: PORTAL_STATUS,
}));
export const POST = route(async (req, { userId }) => {
  const b = await body(req, z.object({ type: z.string(), name: z.string().max(120), config: z.unknown(), secrets: z.record(z.string(), z.string()).nullable().optional(), intervalMinutes: z.number().int().min(30).max(10080).optional() }));
  return createSource(userId, b);
});
