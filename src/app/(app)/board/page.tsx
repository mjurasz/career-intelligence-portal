import { requireUserId } from "@/lib/api";
import { serverDict } from "@/lib/i18n-server";
import { listBoard } from "@/server/application/job-service";
import { syncStatus } from "@/server/application/source-service";
import { BoardClient } from "@/components/board/board-client";

export const dynamic = "force-dynamic";

export default async function BoardPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const userId = await requireUserId();
  const sp = await searchParams;
  const { t, locale } = await serverDict();
  const jobs = await listBoard(userId, {
    q: sp.q,
    minScore: sp.minScore ? Number(sp.minScore) : undefined,
    workModel: sp.workModel,
    sort: (sp.sort as never) ?? "score",
    includeExpired: sp.expired === "1",
  });
  const sync = await syncStatus(userId);
  return <BoardClient jobs={JSON.parse(JSON.stringify(jobs))} t={t} locale={locale} filters={sp} sync={sync} />;
}
