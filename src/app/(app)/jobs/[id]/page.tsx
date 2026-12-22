import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ExternalLink, Send, TrendingDown, TrendingUp } from "lucide-react";
import { requireUserId } from "@/lib/api";
import { serverDict } from "@/lib/i18n-server";
import { formatDate, formatDateTime, formatSalary } from "@/lib/format";
import type { Dict } from "@/lib/i18n";
import { getJobDetail } from "@/server/application/job-service";
import { FULL_TEXT_MIN_CHARS, GAP_CATEGORIES, type GapCategory, type RequirementAssessment } from "@/server/domain/types";
import { Alert, Badge, Bar, Card, CardBody, CardHeader, EmptyState, ScoreBadge } from "@/components/ui/primitives";
import { AutoRefresh, Tabs } from "@/components/ui/client";
import { DescriptionEditor, FetchFullTextButton, JobActions } from "@/components/jobs/job-actions";
import { QuestionCard } from "@/components/jobs/question-card";

export const dynamic = "force-dynamic";

const CATEGORY_TONE: Record<GapCategory, "green" | "blue" | "amber" | "red" | "violet" | "outline"> = {
  fully_matched: "green", partially_matched: "blue", transferable: "violet", missing_in_cv: "blue", confirmation_required: "amber", actual_gap: "red",
};

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const userId = await requireUserId();
  const { id } = await params;
  const d = await getJobDetail(userId, id);
  if (!d) notFound();
  const { t, locale } = await serverDict();
  const pl = locale === "pl";
  const { job, analysis } = d;
  const notRequested = job.analysisStatus === "pending" && !job.analysisRequestedAt;
  const busy = job.analysisStatus === "analyzing" || (job.analysisStatus === "pending" && !notRequested) || ["queued", "generating"].includes(job.cvStatus);
  const salary = formatSalary(job, locale);
  const openQuestions = d.questions.filter((q) => q.status === "open");
  const appliedCv = job.appliedCvVersionId ? d.cvVersions.find((v) => v.id === job.appliedCvVersionId) ?? null : null;

  const overview = analysis ? (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader title={pl ? "Podsumowanie AI" : "AI summary"} description={`${analysis.model} · ${analysis.promptVersion} · ${formatDateTime(analysis.createdAt, locale)}`} />
        <CardBody className="space-y-3 text-sm">
          <p>{analysis.summary}</p>
          {analysis.careerRegression && <Alert tone="warn"><TrendingDown className="mr-1 inline h-4 w-4" />{pl ? "Możliwy regres kariery: rola poniżej Twojego obecnego poziomu." : "Possible career regression: role below your current level."}</Alert>}
          {analysis.overqualified && <Alert tone="warn">{pl ? "Możliwa nadkwalifikacja – rozważ, czy rola da Ci rozwój." : "Possible over-qualification – consider whether the role offers growth."}</Alert>}
          {analysis.growthPotential && <p className="flex gap-1.5"><TrendingUp className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{analysis.growthPotential}</p>}
          {analysis.redFlags.length > 0 && (
            <div><p className="text-xs font-medium uppercase text-muted-foreground">{pl ? "Sygnały ostrzegawcze" : "Red flags"}</p><ul className="ml-4 list-disc">{analysis.redFlags.map((r, i) => <li key={i}>{r}</li>)}</ul></div>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={pl ? "Fakty z ogłoszenia" : "Offer facts"} />
        <CardBody className="space-y-1.5 text-sm">
          <Fact k={pl ? "Rodzina ról" : "Role family"} v={analysis.facts.roleFamily} />
          <Fact k={pl ? "Poziom" : "Seniority"} v={`${analysis.facts.seniority} (${pl ? "Ty" : "you"}: ${analysis.facts.candidateSeniority})`} />
          <Fact k={pl ? "Zakres" : "Scope"} v={analysis.facts.responsibilityScope} />
          <Fact k={pl ? "Branża" : "Industry"} v={analysis.facts.industry ?? "—"} />
          <Fact k={pl ? "Umowa" : "Contract"} v={analysis.facts.contractTypes.join(", ") || "—"} />
          <Fact k={pl ? "Języki" : "Languages"} v={analysis.facts.languages.map((l) => `${l.language}${l.level ? ` ${l.level}` : ""}${l.required ? "" : " (nice)"}`).join(", ") || "—"} />
        </CardBody>
      </Card>
    </div>
  ) : (
    <EmptyState title={notRequested ? t.board.notAnalysed : t.analysis[job.analysisStatus]} description={notRequested ? (pl ? "Analiza AI nie startuje sama. Uruchom ją przyciskiem „Analizuj ponownie” albo zaznacz oferty na Tablicy i wybierz „Analizuj zaznaczone”." : "AI analysis doesn't start on its own. Start it with “Re-analyse”, or select offers on the Board and choose “Analyse selected”.") : job.analysisError ?? (job.analysisStatus === "filtered_out" ? (pl ? "Oferta odrzucona przez filtr wstępny (bez kosztów AI). Możesz wymusić analizę przyciskiem „Analizuj ponownie”." : "Offer dropped by the prefilter (no AI cost). Use “Re-analyse” to force analysis.") : undefined)} />
  );

  const matching = analysis ? (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader title={pl ? "Wymiary oceny" : "Score dimensions"} description={`${pl ? "Formuła" : "Formula"} ${analysis.explanation.formulaVersion}`} />
        <CardBody className="space-y-3">
          {(["technical", "experience", "seniority", "business", "preferences"] as const).map((k) => {
            const s = analysis.scores[k];
            return (
              <div key={k}>
                <div className="flex justify-between text-sm"><span>{t.dims[k]} <span className="text-xs text-muted-foreground">×{s.weight}</span></span><span className="tabular-nums font-medium">{s.score ?? (pl ? "brak danych" : "n/a")}</span></div>
                <Bar value={s.score} />
                <p className="mt-0.5 text-xs text-muted-foreground">{s.basis}</p>
              </div>
            );
          })}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={pl ? "Jak powstał wynik" : "How the score was computed"} />
        <CardBody className="space-y-2 text-sm">
          <Fact k={pl ? "Wynik surowy" : "Raw score"} v={String(analysis.explanation.overallRaw)} />
          <Fact k={t.dims.overall} v={String(analysis.overallScore)} />
          <Fact k={t.dims.confidence} v={`${analysis.confidence}%`} />
          {analysis.explanation.caps.length > 0 && <Fact k={pl ? "Ograniczenia" : "Caps applied"} v={analysis.explanation.caps.join("; ")} />}
          {analysis.explanation.unknowns.length > 0 && <Fact k={pl ? "Brak danych (pominięte, nie liczone jako brak kompetencji)" : "Unknown (excluded, not counted as missing skill)"} v={analysis.explanation.unknowns.join("; ")} />}
          <Fact k={pl ? "Personalizacja" : "Personalisation"} v={`${analysis.explanation.personalization.delta >= 0 ? "+" : ""}${analysis.explanation.personalization.delta} ${analysis.explanation.personalization.reasons.join("; ")}`} />
          <div className="flex flex-wrap gap-1 pt-1">{GAP_CATEGORIES.map((c) => <Badge key={c} tone={CATEGORY_TONE[c]}>{t.gap[c]}: {analysis.explanation.counts[c] ?? 0}</Badge>)}</div>
          <p className="text-xs text-muted-foreground">{pl ? "Rekomendacja" : "Recommendation"}: <strong>{analysis.recommendation}</strong></p>
        </CardBody>
      </Card>
    </div>
  ) : null;

  const gaps = analysis ? (
    <div className="space-y-4">
      {openQuestions.length > 0 && (
        <Card>
          <CardHeader title={pl ? `Pytania do Ciebie (${openQuestions.length})` : `Questions for you (${openQuestions.length})`} description={pl ? "Odpowiedzi aktualizują profil i nie będą zadawane ponownie." : "Answers update your profile and won't be asked again."} />
          <CardBody className="space-y-2">{openQuestions.map((q) => <QuestionCard key={q.id} q={q} t={t} locale={locale} />)}</CardBody>
        </Card>
      )}
      {GAP_CATEGORIES.map((c) => {
        const reqs = analysis.requirements.filter((r) => r.category === c);
        if (!reqs.length) return null;
        return (
          <Card key={c}>
            <CardHeader title={<span className="flex items-center gap-2"><Badge tone={CATEGORY_TONE[c]}>{t.gap[c]}</Badge> <span className="text-sm text-muted-foreground">{reqs.length}</span></span>} />
            <CardBody className="divide-y p-0">{reqs.map((r) => <Requirement key={r.id} r={r} pl={pl} />)}</CardBody>
          </Card>
        );
      })}
    </div>
  ) : null;

  const sources = (
    <div className="space-y-4">
      <Card>
        <CardHeader title={pl ? "Wystąpienia oferty" : "Where this offer was seen"} description={pl ? "Duplikaty z różnych źródeł są łączone w jedną ofertę." : "Duplicates from different sources are merged into one offer."} />
        <CardBody className="p-0">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2">{pl ? "Źródło" : "Source"}</th><th>{pl ? "Pierwszy raz" : "First seen"}</th><th>{pl ? "Ostatnio" : "Last seen"}</th><th>Status</th><th></th></tr></thead>
            <tbody>{d.postings.map((p) => (
              <tr key={p.id} className="border-t"><td className="px-4 py-2">{p.sourceType}</td><td>{formatDate(p.firstSeenAt, locale)}</td><td>{formatDate(p.lastSeenAt, locale)}</td><td>{p.missedSyncs > 0 ? <Badge tone="amber">missed {p.missedSyncs}</Badge> : <Badge tone="green">active</Badge>}</td><td className="pr-4 text-right">{p.url && <a href={p.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs hover:underline">{pl ? "Otwórz" : "Open"} <ExternalLink className="h-3 w-3" /></a>}</td></tr>
            ))}</tbody>
          </table>
        </CardBody>
      </Card>
      {job.repostOfJobId && <Alert tone="info">{pl ? "Ta oferta wygląda na ponowną publikację wcześniejszej:" : "This offer looks like a repost of an earlier one:"} <Link className="underline" href={`/jobs/${job.repostOfJobId}`}>{pl ? "zobacz" : "view"}</Link></Alert>}
      {d.feedback.length > 0 && (
        <Card><CardHeader title={pl ? "Twoje decyzje" : "Your decisions"} /><CardBody className="space-y-1 text-sm">{d.feedback.map((f) => <p key={f.id}>{formatDateTime(f.createdAt, locale)} · <strong>{f.action}</strong>{f.reasonCode ? ` · ${t.reasons[f.reasonCode as keyof Dict["reasons"]] ?? f.reasonCode}` : ""}{f.note ? ` – ${f.note}` : ""}</p>)}</CardBody></Card>
      )}
      {d.previousAnalyses.length > 0 && (
        <Card><CardHeader title={pl ? "Wcześniejsze analizy" : "Previous analyses"} /><CardBody className="space-y-1 text-sm">{d.previousAnalyses.map((a) => <p key={a.id}>{formatDateTime(a.createdAt, locale)} · {a.overallScore} · {a.model} · profile v{a.profileVersion}</p>)}</CardBody></Card>
      )}
    </div>
  );

  const cvs = d.cvVersions.length ? (
    <Card>
      <CardBody className="divide-y p-0">
        {d.cvVersions.map((v) => (
          <Link key={v.id} href={`/cv/${v.id}`} className="flex items-center justify-between px-4 py-2.5 text-sm hover:bg-muted">
            <span>v{v.versionNumber} · {v.language.toUpperCase()} · {v.createdBy}</span>
            <span className="flex items-center gap-2"><Badge tone={v.status === "final" ? "green" : v.status === "superseded" ? "outline" : "blue"}>{v.status}</Badge><span className="text-xs text-muted-foreground">{formatDateTime(v.createdAt, locale)}</span></span>
          </Link>
        ))}
      </CardBody>
    </Card>
  ) : (
    <EmptyState title={t.cvStatus[job.cvStatus]} description={(pl ? "CV jest generowane automatycznie po akceptacji oferty." : "A tailored CV is generated automatically when you accept the offer.")} />
  );

  return (
    <div className="mx-auto max-w-6xl">
      <AutoRefresh active={busy} seconds={5} />
      <Link href="/board" className="text-xs text-muted-foreground hover:underline">← {t.nav.board}</Link>
      <div className="mt-2 mb-4 flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight">{job.title}</h1>
          <p className="text-sm text-muted-foreground">{[job.companyName, job.locationText, job.workModel !== "unknown" ? job.workModel : null, salary].filter(Boolean).join(" · ")}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {job.isDemo && <Badge tone="violet">{t.common.demo}</Badge>}
            <Badge tone="outline">{notRequested ? t.board.notAnalysed : t.analysis[job.analysisStatus]}</Badge>
            {job.availability === "expired" && <Badge tone="red"><AlertTriangle className="h-3 w-3" /> {t.board.expired}</Badge>}
            {job.isExploration && <Badge tone="blue">{t.board.explore}</Badge>}
            {job.primaryUrl && <a href={job.primaryUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs hover:underline">{pl ? "Oryginalna oferta" : "Original offer"} <ExternalLink className="h-3 w-3" /></a>}
          </div>
        </div>
        <div className="flex items-center gap-3">
          {analysis && <div className="text-right"><ScoreBadge score={job.personalizedScore ?? job.overallScore} size="lg" /><p className="mt-1 text-[11px] text-muted-foreground">{t.dims.confidence}: {analysis.confidence}%</p></div>}
        </div>
      </div>
      <div className="mb-4"><JobActions jobId={job.id} status={job.status} t={t} locale={locale} /></div>
      {job.status === "applied" && (
        <Alert tone="info" className="mb-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="inline-flex items-center gap-1.5 font-medium"><Send className="h-4 w-4" />{pl ? "Zaaplikowano" : "Applied"}{job.appliedAt ? ` ${formatDateTime(job.appliedAt, locale)}` : ""}</span>
            {appliedCv && <Link className="underline" href={`/cv/${appliedCv.id}`}>{pl ? `Wysłane CV: v${appliedCv.versionNumber}` : `CV sent: v${appliedCv.versionNumber}`}</Link>}
            <span className="text-muted-foreground">{pl ? "Treść oferty jest zamrożona – nie nadpiszą jej kolejne pobrania ani wygaśnięcie ogłoszenia." : "The ad text is frozen – later syncs or the ad expiring won't overwrite it."}</span>
          </div>
          {job.descriptionText.trim().length < FULL_TEXT_MIN_CHARS && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span>{pl ? "Zapisana treść wygląda na skrót ze źródła." : "The stored text looks like a source snippet."}{job.fullTextError ? ` (${job.fullTextError})` : ""}</span>
              <FetchFullTextButton jobId={job.id} locale={locale} />
            </div>
          )}
        </Alert>
      )}
      <Tabs
        tabs={[
          { value: "overview", label: pl ? "Przegląd" : "Overview", content: overview },
          ...(matching ? [{ value: "matching", label: pl ? "Dopasowanie" : "Matching", content: matching }] : []),
          ...(gaps ? [{ value: "gaps", label: <>{pl ? "Analiza luk" : "Gap analysis"}{openQuestions.length > 0 && <Badge tone="amber" className="ml-1.5">{openQuestions.length}</Badge>}</>, content: gaps }] : []),
          { value: "description", label: pl ? "Treść" : "Description", content: <DescriptionEditor jobId={job.id} initial={job.descriptionText ?? ""} locale={locale} applied={job.status === "applied"} /> },
          { value: "sources", label: pl ? "Źródła i historia" : "Sources & history", content: sources },
          { value: "cv", label: `CV (${d.cvVersions.length})`, content: cvs },
        ]}
      />
    </div>
  );
}

function Fact({ k, v }: { k: string; v: string }) {
  return <div className="flex gap-2"><span className="w-40 shrink-0 text-muted-foreground">{k}</span><span className="min-w-0">{v}</span></div>;
}

function Requirement({ r, pl }: { r: RequirementAssessment; pl: boolean }) {
  return (
    <div className="px-4 py-2.5 text-sm">
      <div className="flex items-start gap-2">
        <Badge tone={r.importance === "must" ? "red" : "outline"} className="shrink-0">{r.importance === "must" ? (pl ? "wymagane" : "must") : "nice"}</Badge>
        <div className="min-w-0 flex-1">
          <p className="font-medium">{r.text}</p>
          <p className="text-xs text-muted-foreground">{r.evidence}</p>
          {r.cvSuggestion && <p className="mt-1 text-xs">{pl ? "Sugestia do CV" : "CV suggestion"}: <em>{r.cvSuggestion}</em></p>}
        </div>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{Math.round(r.confidence * 100)}%</span>
      </div>
    </div>
  );
}
