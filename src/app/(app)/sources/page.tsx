import { desc, eq } from "drizzle-orm";
import { requireUserId } from "@/lib/api";
import { serverDict } from "@/lib/i18n-server";
import { listSources, syncStatus } from "@/server/application/source-service";
import { ADAPTERS, PORTAL_STATUS } from "@/server/integrations/registry";
import { db, schema } from "@/server/infrastructure/db/client";
import { getPreferences } from "@/server/application/preference-service";
import { pracujSearchLinks } from "@/server/integrations/adapters/pracuj";
import { SourcesClient } from "@/components/sources/sources-client";

export const dynamic = "force-dynamic";

export default async function SourcesPage() {
  const userId = await requireUserId();
  const { t, locale } = await serverDict();
  const [sources, runs, sync, prefs] = await Promise.all([
    listSources(userId),
    db().select().from(schema.syncRuns).where(eq(schema.syncRuns.userId, userId)).orderBy(desc(schema.syncRuns.startedAt)).limit(60),
    syncStatus(userId),
    getPreferences(userId),
  ]);
  const adapters = Object.values(ADAPTERS).map((a) => ({ type: a.type, displayName: a.displayName, description: a.description, compliance: a.compliance, scheduled: a.scheduled, requiresSecrets: Boolean(a.secretsSchema), defaultIntervalMinutes: a.defaultIntervalMinutes, experimental: Boolean(a.experimental) }));
  return <SourcesClient t={t} locale={locale} data={JSON.parse(JSON.stringify({ sources, runs, adapters, portals: PORTAL_STATUS, autoSync: sync.autoSync, autoAnalyze: sync.autoAnalyze, pracujLinks: pracujSearchLinks(sources.find((s) => s.type === "pracuj")?.config, prefs.desiredRoles) }))} />;
}
