import { requireUserId } from "@/lib/api";
import { serverDict } from "@/lib/i18n-server";
import { getSettings } from "@/server/application/user-service";
import { aiUsage } from "@/server/application/insights-service";
import { AI_MODULES, AVAILABLE_MODELS, mergeAiSettings } from "@/server/ai/settings";
import { isAiConfigured } from "@/server/ai/gateway";
import { ALL_PROMPTS } from "@/server/ai/prompts";
import { AiSettingsClient } from "@/components/settings/ai-client";
import { Alert, Card, CardBody, CardHeader, EmptyState, Stat } from "@/components/ui/primitives";
import { TrendLine } from "@/components/charts/charts";

export const dynamic = "force-dynamic";

export default async function AiPage() {
  const userId = await requireUserId();
  const { t, locale } = await serverDict();
  const pl = locale === "pl";
  const [settings, usage] = await Promise.all([getSettings(userId), aiUsage(userId, 30)]);
  const ai = mergeAiSettings(settings.ai);
  const byDay = new Map<string, number>();
  const byModule = new Map<string, { calls: number; cached: number; errors: number; input: number; output: number; cost: number; model: string }>();
  for (const r of usage) {
    byDay.set(r.day, (byDay.get(r.day) ?? 0) + (r.cost ?? 0));
    const k = `${r.module}|${r.model}`;
    const m = byModule.get(k) ?? { calls: 0, cached: 0, errors: 0, input: 0, output: 0, cost: 0, model: r.model };
    m.calls += r.calls; m.cached += r.cached; m.errors += r.errors; m.input += r.input ?? 0; m.output += r.output ?? 0; m.cost += r.cost ?? 0;
    byModule.set(k, m);
  }
  const days = [...byDay.entries()].sort().map(([day, cost]) => ({ day: day.slice(5), cost: Math.round(cost * 100) / 100 }));
  const total = [...byModule.values()].reduce((a, b) => a + b.cost, 0);
  const calls = [...byModule.values()].reduce((a, b) => a + b.calls, 0);
  const cached = [...byModule.values()].reduce((a, b) => a + b.cached, 0);

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <h1 className="text-xl font-semibold tracking-tight">{t.nav.ai}</h1>
      {isAiConfigured() ? (
        <Alert>{pl ? "Klucz Anthropic API jest skonfigurowany (zmienna środowiskowa ANTHROPIC_API_KEY – nie jest przechowywany w bazie ani pokazywany)." : "The Anthropic API key is configured (ANTHROPIC_API_KEY environment variable – never stored in the database or displayed)."}</Alert>
      ) : (
        <Alert tone="warn">{pl ? "Brak ANTHROPIC_API_KEY. Ustaw klucz z Claude Console (console.anthropic.com) w pliku .env i zrestartuj aplikację oraz workera. Uwaga: subskrypcja Claude (claude.ai) nie daje dostępu do API – API jest rozliczane osobno." : "ANTHROPIC_API_KEY is missing. Set a key from the Claude Console (console.anthropic.com) in .env and restart the app and worker. Note: a Claude (claude.ai) subscription does not include API access – the API is billed separately."}</Alert>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={pl ? "Koszt (30 dni)" : "Cost (30 days)"} value={`$${total.toFixed(2)}`} />
        <Stat label={pl ? "Wywołania" : "Calls"} value={calls} />
        <Stat label={pl ? "Z cache (bez kosztu)" : "Served from cache (free)"} value={cached} />
        <Stat label={pl ? "Budżet miesięczny" : "Monthly budget"} value={`$${ai.monthlyBudgetUsd}`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={pl ? "Koszt dzienny (USD)" : "Daily cost (USD)"} />
          <CardBody>{days.length > 1 ? <TrendLine data={days} x="day" y="cost" unit="USD" caption="Daily AI cost" /> : <EmptyState title={t.common.empty} />}</CardBody>
        </Card>
        <Card>
          <CardHeader title={pl ? "Zużycie wg modułu" : "Usage by module"} />
          <CardBody className="overflow-x-auto p-0">
            <table className="w-full text-xs">
              <thead className="text-left text-muted-foreground"><tr><th className="px-4 py-2">{pl ? "Moduł" : "Module"}</th><th>Model</th><th className="text-right">{pl ? "wyw." : "calls"}</th><th className="text-right">cache</th><th className="text-right">{pl ? "błędy" : "errors"}</th><th className="text-right">in/out tok</th><th className="pr-4 text-right">USD</th></tr></thead>
              <tbody>{[...byModule.entries()].map(([k, m]) => <tr key={k} className="border-t"><td className="px-4 py-1.5">{k.split("|")[0]}</td><td>{m.model}</td><td className="text-right tabular-nums">{m.calls}</td><td className="text-right tabular-nums">{m.cached}</td><td className="text-right tabular-nums">{m.errors}</td><td className="text-right tabular-nums">{m.input}/{m.output}</td><td className="pr-4 text-right tabular-nums">{m.cost.toFixed(3)}</td></tr>)}</tbody>
            </table>
          </CardBody>
        </Card>
      </div>
      <AiSettingsClient locale={locale} initial={ai} modules={AI_MODULES} models={AVAILABLE_MODELS} />
      <Card>
        <CardHeader title={pl ? "Wersje promptów" : "Prompt versions"} description={pl ? "Każde wywołanie zapisuje wersję promptu – wyniki są odtwarzalne." : "Every call records the prompt version – results are reproducible."} />
        <CardBody className="grid gap-1 text-xs md:grid-cols-3">{ALL_PROMPTS.map((p) => <p key={p.id}><code>{p.id}</code> @ {p.version}</p>)}</CardBody>
      </Card>
    </div>
  );
}
