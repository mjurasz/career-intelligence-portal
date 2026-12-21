import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { requireUserId } from "@/lib/api";
import { serverDict } from "@/lib/i18n-server";
import { getVersion, listVersions, renderVersion } from "@/server/application/cv-service";
import { db, schema } from "@/server/infrastructure/db/client";
import { CvWorkbench } from "@/components/cv/cv-workbench";

export const dynamic = "force-dynamic";

export default async function CvPage({ params }: { params: Promise<{ id: string }> }) {
  const userId = await requireUserId();
  const { id } = await params;
  const v = await getVersion(userId, id);
  if (!v) notFound();
  const { t, locale } = await serverDict();
  const [versions, job] = await Promise.all([
    v.jobId ? listVersions(userId, v.jobId) : Promise.resolve([]),
    v.jobId ? db().query.jobs.findFirst({ where: and(eq(schema.jobs.userId, userId), eq(schema.jobs.id, v.jobId)), columns: { id: true, title: true, companyName: true, isDemo: true } }) : Promise.resolve(null),
  ]);
  return (
    <CvWorkbench
      t={t}
      locale={locale}
      version={JSON.parse(JSON.stringify({ id: v.id, jobId: v.jobId, versionNumber: v.versionNumber, status: v.status, language: v.language, template: v.template, base: v.base, changes: v.changes, rejectedByValidator: v.rejectedByValidator, model: v.model, promptVersion: v.promptVersion, createdBy: v.createdBy, createdAt: v.createdAt }))}
      rendered={renderVersion(v)}
      versions={versions.map((x) => ({ id: x.id, versionNumber: x.versionNumber, status: x.status, createdBy: x.createdBy, createdAt: x.createdAt.toISOString() }))}
      job={job ?? null}
    />
  );
}
