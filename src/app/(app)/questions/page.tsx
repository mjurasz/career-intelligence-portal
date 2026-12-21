import { inArray } from "drizzle-orm";
import { requireUserId } from "@/lib/api";
import { serverDict } from "@/lib/i18n-server";
import { listQuestions } from "@/server/application/question-service";
import { db, schema } from "@/server/infrastructure/db/client";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { QuestionCard } from "@/components/jobs/question-card";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function QuestionsPage({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const userId = await requireUserId();
  const { all } = await searchParams;
  const { t, locale } = await serverDict();
  const pl = locale === "pl";
  const qs = await listQuestions(userId, all ? "all" : "open");
  const jobIds = [...new Set(qs.map((q) => q.jobId).filter((x): x is string => !!x))];
  const jobs = jobIds.length ? await db().select({ id: schema.jobs.id, title: schema.jobs.title }).from(schema.jobs).where(inArray(schema.jobs.id, jobIds)) : [];
  const titles = new Map(jobs.map((j) => [j.id, j.title]));
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title={t.nav.questions}
        description={pl ? "Pytania z analizy luk. Każda odpowiedź aktualizuje Master Career Profile; to samo pytanie nie zostanie zadane ponownie." : "Questions from gap analysis. Every answer updates your Master Career Profile; the same question is never asked twice."}
        actions={<Link href={all ? "/questions" : "/questions?all=1"} className="text-sm underline">{all ? (pl ? "Tylko otwarte" : "Open only") : pl ? "Pokaż wszystkie" : "Show all"}</Link>}
      />
      {qs.length === 0 ? <EmptyState title={pl ? "Brak otwartych pytań" : "No open questions"} /> : <div className="space-y-2">{qs.map((q) => <QuestionCard key={q.id} q={{ ...q, jobTitle: q.jobId ? titles.get(q.jobId) : null }} t={t} locale={locale} showJob />)}</div>}
    </div>
  );
}
