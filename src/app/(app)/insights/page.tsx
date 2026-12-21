import { requireUserId } from "@/lib/api";
import { serverDict } from "@/lib/i18n-server";
import { dashboard } from "@/server/application/insights-service";
import { feedbackHistory } from "@/server/application/preference-service";
import { Alert, Badge, Card, CardBody, CardHeader, EmptyState, PageHeader, Stat } from "@/components/ui/primitives";
import { RankedBars, TrendLine } from "@/components/charts/charts";

export const dynamic = "force-dynamic";

const fmt = (n: number | null, locale: string) => (n == null ? "—" : new Intl.NumberFormat(locale === "pl" ? "pl-PL" : "en-GB").format(n));

export default async function InsightsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const userId = await requireUserId();
  const { days } = await searchParams;
  const windowDays = [30, 90, 180, 365].includes(Number(days)) ? Number(days) : 90;
  const { t, locale } = await serverDict();
  const pl = locale === "pl";
  const [d, fb] = await Promise.all([dashboard(userId, windowDays), feedbackHistory(userId)]);
  const trends = d.trends.map((s) => ({ day: String(s.day).slice(5), active: Number((s as Record<string, unknown>).active ?? 0) }));
  const reasons = new Map<string, number>();
  for (const f of fb) if (f.reasonCode) reasons.set(f.reasonCode, (reasons.get(f.reasonCode) ?? 0) + 1);
  const reasonRows = [...reasons.entries()].sort((a, b) => b[1] - a[1]).map(([r, n]) => ({ reason: t.reasons[r as keyof typeof t.reasons] ?? r, n }));

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <PageHeader
        title={t.nav.insights}
        actions={<div className="flex gap-1 text-sm">{[30, 90, 180, 365].map((n) => <a key={n} href={`/insights?days=${n}`} className={`rounded-md border px-2.5 py-1 ${n === windowDays ? "bg-accent font-medium" : "hover:bg-muted"}`}>{n}d</a>)}</div>}
      />
      <Alert tone="info">{t.sampleCaveat} {pl ? `Próbka: ${d.sample.analysedJobs} przeanalizowanych ofert, ${d.sample.salariesDisclosed} z jawnym wynagrodzeniem, ${d.sample.enabledSources} aktywnych źródeł.` : `Sample: ${d.sample.analysedJobs} analysed offers, ${d.sample.salariesDisclosed} with a disclosed salary, ${d.sample.enabledSources} enabled sources.`}{d.sample.analysedJobs < 30 && <strong> {pl ? "Mała próbka – traktuj wnioski ostrożnie." : "Small sample – treat conclusions with caution."}</strong>}</Alert>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={pl ? "Mediana wynagrodzeń (PLN/mies.)" : "Median salary (PLN/month)"} value={fmt(d.salary.overall.median, locale)} hint={`n = ${d.salary.overall.n}`} />
        <Stat label="P25" value={fmt(d.salary.overall.p25, locale)} />
        <Stat label="P75" value={fmt(d.salary.overall.p75, locale)} />
        <Stat label={pl ? "Oferty w oknie" : "Offers in window"} value={d.sample.analysedJobs} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={pl ? "Aktywne oferty w czasie" : "Active offers over time"} description={pl ? "Dzienne migawki" : "Daily snapshots"} />
          <CardBody>{trends.length > 1 ? <TrendLine data={trends} x="day" y="active" caption="Active offers over time" /> : <EmptyState title={pl ? "Za mało migawek" : "Not enough snapshots yet"} description={pl ? "Migawka jest zapisywana raz dziennie przez workera." : "The worker records one snapshot per day."} />}</CardBody>
        </Card>
        <Card>
          <CardHeader title={pl ? "Oferty wg źródła" : "Offers by source"} />
          <CardBody>{d.bySource.length ? <RankedBars data={d.bySource} x="source" y="n" caption="Offers by source" /> : <EmptyState title={t.common.empty} />}</CardBody>
        </Card>
        <Card>
          <CardHeader title={pl ? "Kategorie stanowisk – najlepsze dopasowanie" : "Role categories – best fit"} />
          <CardBody className="p-0">
            {d.categories.length ? (
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2">{pl ? "Kategoria" : "Category"}</th><th className="text-right">{pl ? "Ofert" : "Offers"}</th><th className="text-right">{pl ? "Śr. ocena" : "Avg score"}</th><th className="pr-4 text-right">{pl ? "Zaakcept." : "Accepted"}</th></tr></thead>
                <tbody>{d.categories.map((c) => <tr key={c.category} className="border-t"><td className="px-4 py-1.5">{c.category}</td><td className="text-right tabular-nums">{c.n}</td><td className="text-right tabular-nums">{c.avg}</td><td className="pr-4 text-right tabular-nums">{c.accepted}</td></tr>)}</tbody>
              </table>
            ) : <div className="p-4"><EmptyState title={t.common.empty} /></div>}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={pl ? "Mediana wynagrodzeń wg kategorii" : "Median salary by category"} description={pl ? "Tylko jawne widełki, min. 3 oferty; estymacje źródeł pominięte." : "Disclosed ranges only, min. 3 offers; source estimates excluded."} />
          <CardBody>{d.salary.byCategory.length ? <RankedBars data={d.salary.byCategory.map((c) => ({ category: `${c.category} (n=${c.n})`, median: c.median ?? 0 }))} x="category" y="median" unit="PLN" caption="Median salary by category" /> : <EmptyState title={t.common.empty} />}</CardBody>
        </Card>
        <Card>
          <CardHeader title={pl ? "Najczęstsze rzeczywiste luki" : "Most frequent real gaps"} description={pl ? "Kandydaci do rozwoju kompetencji" : "Candidates for upskilling"} />
          <CardBody>{d.realGaps.length ? <RankedBars data={d.realGaps.slice(0, 10)} x="skill" y="n" caption="Real gaps" /> : <EmptyState title={t.common.empty} />}</CardBody>
        </Card>
        <Card>
          <CardHeader title={pl ? "Powody odrzuceń" : "Rejection reasons"} />
          <CardBody>{reasonRows.length ? <RankedBars data={reasonRows} x="reason" y="n" caption="Rejection reasons" /> : <EmptyState title={t.common.empty} />}</CardBody>
        </Card>
      </div>

      {d.careerPaths.length > 0 && (
        <Card>
          <CardHeader title={pl ? "Ścieżki kariery" : "Career paths"} />
          <CardBody className="grid gap-2 md:grid-cols-3">{d.careerPaths.map((c) => <div key={c.id} className="rounded-md border p-3 text-sm"><p className="font-medium">{c.title} <Badge tone="outline">{c.fitScore}</Badge></p><p className="text-xs text-muted-foreground">{c.rationale}</p></div>)}</CardBody>
        </Card>
      )}
    </div>
  );
}
