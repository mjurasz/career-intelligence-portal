import Link from "next/link";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { requireUserId } from "@/lib/api";
import { serverDict } from "@/lib/i18n-server";
import { dashboard } from "@/server/application/insights-service";
import { db, schema } from "@/server/infrastructure/db/client";
import { isAiConfigured } from "@/server/ai/gateway";
import { Alert, Badge, Card, CardBody, CardHeader, EmptyState, PageHeader, ScoreBadge, Stat } from "@/components/ui/primitives";
import { ColumnChart, RankedBars } from "@/components/charts/charts";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const userId = await requireUserId();
  const { t, locale } = await serverDict();
  const pl = locale === "pl";
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const [d, best, [{ open }], [{ spend }], profile] = await Promise.all([
    dashboard(userId, 90),
    db().select({ id: schema.jobs.id, title: schema.jobs.title, companyName: schema.jobs.companyName, score: sql<number>`coalesce(${schema.jobs.personalizedScore}, ${schema.jobs.overallScore})`, isDemo: schema.jobs.isDemo }).from(schema.jobs).where(and(eq(schema.jobs.userId, userId), eq(schema.jobs.status, "pending_review"))).orderBy(sql`coalesce(${schema.jobs.personalizedScore}, ${schema.jobs.overallScore}) desc nulls last`).limit(6),
    db().select({ open: sql<number>`count(*)::int` }).from(schema.gapQuestions).where(and(eq(schema.gapQuestions.userId, userId), eq(schema.gapQuestions.status, "open"))),
    db().select({ spend: sql<number>`coalesce(sum(cost_usd), 0)::float` }).from(schema.aiCalls).where(and(eq(schema.aiCalls.userId, userId), gte(schema.aiCalls.createdAt, monthStart))),
    db().query.careerProfiles.findFirst({ where: eq(schema.careerProfiles.userId, userId) }),
  ]);
  void desc;
  const sc = d.statusCounts as Record<string, number | undefined>;

  const setup = [
    { done: isAiConfigured(), label: pl ? "Skonfiguruj klucz ANTHROPIC_API_KEY" : "Configure ANTHROPIC_API_KEY", href: "/ai" },
    { done: !!profile, label: pl ? "Wgraj CV i przeanalizuj profil" : "Upload your CV and analyse the profile", href: "/profile" },
    { done: d.sample.enabledSources > 0, label: pl ? "Dodaj źródło ofert" : "Add a job source", href: "/sources" },
  ].filter((s) => !s.done);

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <PageHeader title={t.nav.dashboard} />
      {setup.length > 0 && (
        <Alert tone="info">
          <p className="mb-1 font-medium">{pl ? "Do skonfigurowania:" : "Getting started:"}</p>
          <ul className="ml-4 list-disc">{setup.map((s) => <li key={s.href}><Link className="underline" href={s.href}>{s.label}</Link></li>)}</ul>
        </Alert>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        <Stat label={pl ? "Nowe (7 dni)" : "New (7 days)"} value={d.newLast7Days} />
        <Stat label={t.columns.pending_review} value={sc.pending_review ?? 0} />
        <Stat label={t.columns.accepted} value={sc.accepted ?? 0} />
        <Stat label={t.columns.applied} value={sc.applied ?? 0} />
        <Stat label={t.nav.questions} value={open} />
        <Stat label={pl ? "Koszt AI (miesiąc)" : "AI cost (month)"} value={`$${spend.toFixed(2)}`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={pl ? "Najlepsze oferty do decyzji" : "Top offers awaiting your decision"} />
          <CardBody className="divide-y p-0">
            {best.length === 0 ? <div className="p-4"><EmptyState title={t.common.empty} /></div> : best.map((j) => (
              <Link key={j.id} href={`/jobs/${j.id}`} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-muted">
                <ScoreBadge score={j.score} size="sm" />
                <span className="min-w-0 flex-1 truncate"><span className="font-medium">{j.title}</span> <span className="text-muted-foreground">· {j.companyName ?? "—"}</span></span>
                {j.isDemo && <Badge tone="violet">{t.common.demo}</Badge>}
              </Link>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={pl ? "Rozkład ocen dopasowania" : "Match score distribution"} description={pl ? `Ostatnie ${d.windowDays} dni · ${d.sample.analysedJobs} ofert` : `Last ${d.windowDays} days · ${d.sample.analysedJobs} offers`} />
          <CardBody>{d.sample.analysedJobs ? <ColumnChart data={d.scoreDistribution} x="range" y="n" caption="Score distribution" unit={pl ? "ofert" : "offers"} /> : <EmptyState title={t.common.empty} />}</CardBody>
        </Card>
        <Card>
          <CardHeader title={pl ? "Najczęściej wymagane kompetencje" : "Most requested skills"} />
          <CardBody>{d.topSkills.length ? <RankedBars data={d.topSkills.slice(0, 10)} x="skill" y="n" caption="Top skills" /> : <EmptyState title={t.common.empty} />}</CardBody>
        </Card>
        <Card>
          <CardHeader title={pl ? "Luki: rzeczywiste vs. brak w CV" : "Gaps: real vs. missing from CV"} description={pl ? "Brak w CV = masz kompetencję, ale jej nie opisałeś." : "Missing in CV = you have the skill but haven't documented it."} />
          <CardBody className="grid grid-cols-2 gap-4 text-sm">
            <div><p className="mb-1 text-xs font-semibold uppercase text-muted-foreground">{t.gap.actual_gap}</p>{d.realGaps.slice(0, 8).map((g) => <p key={g.skill} className="flex justify-between"><span>{g.skill}</span><span className="tabular-nums text-muted-foreground">{g.n}{g.must ? ` (${g.must} must)` : ""}</span></p>)}{!d.realGaps.length && <p className="text-muted-foreground">—</p>}</div>
            <div><p className="mb-1 text-xs font-semibold uppercase text-muted-foreground">{t.gap.missing_in_cv}</p>{d.cvGaps.slice(0, 8).map((g) => <p key={g.skill} className="flex justify-between"><span>{g.skill}</span><span className="tabular-nums text-muted-foreground">{g.n}</span></p>)}{!d.cvGaps.length && <p className="text-muted-foreground">—</p>}</div>
          </CardBody>
        </Card>
      </div>
      <p className="text-xs text-muted-foreground">{t.sampleCaveat}</p>
    </div>
  );
}
