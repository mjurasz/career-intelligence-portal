"use client";
import { useState } from "react";
import { Lock, Sparkles, Trash2, Unlock } from "lucide-react";
import type { Dict } from "@/lib/i18n";
import { SENIORITY_LEVELS, WORK_MODELS, type SearchPreferences } from "@/server/domain/types";
import { Alert, Badge, Button, Card, CardBody, CardHeader, Field, Input, PageHeader, Select } from "@/components/ui/primitives";
import { ErrorText, TagInput, useApi } from "@/components/ui/client";
import { cn } from "@/lib/format";

interface Learned { id: string; dimension: string; value: string; weight: number; evidenceCount: number; source: string; locked: boolean }

function Checks<T extends string>({ options, value, onChange }: { options: readonly T[]; value: T[]; onChange: (v: T[]) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button key={o} type="button" onClick={() => onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o])} className={cn("rounded-full border px-2.5 py-0.5 text-xs", value.includes(o) ? "border-primary bg-accent font-medium" : "hover:bg-muted")}>{o}</button>
      ))}
    </div>
  );
}

export function PreferencesClient({ t, locale, prefs, learned }: { t: Dict; locale: string; prefs: SearchPreferences; learned: Learned[] }) {
  const pl = locale === "pl";
  const [p, setP] = useState(prefs);
  const set = <K extends keyof SearchPreferences>(k: K, v: SearchPreferences[K]) => setP((prev) => ({ ...prev, [k]: v }));
  const { call, busy, error } = useApi();
  const ai = useApi();
  const [insights, setInsights] = useState<{ insights: string[]; suggestions: { field: string; value: string; rationale: string }[] } | null>(null);
  const [saved, setSaved] = useState(false);

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={t.nav.preferences} actions={<Button disabled={busy} onClick={async () => { setSaved(false); if (await call("/api/v1/preferences", { method: "PUT", json: p })) setSaved(true); }}>{t.common.save}</Button>} />
      {saved && <Alert>{t.common.saved}</Alert>}
      <ErrorText error={error} />
      <Card>
        <CardHeader title={pl ? "Czego szukasz" : "What you are looking for"} />
        <CardBody className="grid gap-4 md:grid-cols-2">
          <Field label={pl ? "Docelowe role" : "Desired roles"} hint={pl ? "Zasilają zapytania do źródeł (obok ścieżek kariery z profilu)." : "Feed source queries (alongside career paths from your profile)."}><TagInput value={p.desiredRoles} onChange={(v) => set("desiredRoles", v)} /></Field>
          <Field label={pl ? "Wykluczone słowa kluczowe" : "Excluded keywords"} hint={pl ? "Oferty z tymi słowami są odfiltrowywane przed AI (bez kosztów)." : "Offers containing these are filtered out before AI (no cost)."}><TagInput value={p.excludedKeywords} onChange={(v) => set("excludedKeywords", v)} /></Field>
          <Field label={pl ? "Wymagane słowa kluczowe" : "Required keywords"}><TagInput value={p.requiredKeywords} onChange={(v) => set("requiredKeywords", v)} /></Field>
          <Field label={pl ? "Poziomy stanowisk" : "Seniority levels"}><Checks options={SENIORITY_LEVELS} value={p.seniorityLevels} onChange={(v) => set("seniorityLevels", v)} /></Field>
          <Field label={pl ? "Branże preferowane" : "Preferred industries"}><TagInput value={p.industriesPreferred} onChange={(v) => set("industriesPreferred", v)} /></Field>
          <Field label={pl ? "Branże wykluczone" : "Excluded industries"}><TagInput value={p.industriesExcluded} onChange={(v) => set("industriesExcluded", v)} /></Field>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={pl ? "Warunki zatrudnienia" : "Employment conditions"} />
        <CardBody className="grid gap-4 md:grid-cols-3">
          <Field label={pl ? "Model pracy" : "Work model"}><Checks options={WORK_MODELS.filter((w) => w !== "unknown")} value={p.workModels} onChange={(v) => set("workModels", v)} /></Field>
          <Field label={pl ? "Lokalizacje" : "Locations"}><TagInput value={p.locations} onChange={(v) => set("locations", v)} /></Field>
          <Field label={pl ? "Miasto zamieszkania" : "Home city"}><Input value={p.homeCity ?? ""} onChange={(e) => set("homeCity", e.target.value || null)} /></Field>
          <Field label={pl ? "Min. wynagrodzenie (mies. brutto)" : "Min. salary (monthly gross)"}><Input type="number" min={0} value={p.minSalaryMonthly ?? ""} onChange={(e) => set("minSalaryMonthly", e.target.value ? Number(e.target.value) : null)} /></Field>
          <Field label={pl ? "Waluta" : "Currency"}><Select value={p.salaryCurrency} onChange={(e) => set("salaryCurrency", e.target.value)}>{["PLN", "EUR", "USD", "GBP", "CHF"].map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label={pl ? "Rodzaj umowy" : "Contract type"}><Checks options={["uop", "b2b", "uz", "uod"] as const} value={p.contractTypes as ("uop" | "b2b" | "uz" | "uod")[]} onChange={(v) => set("contractTypes", v)} /></Field>
          <Field label={pl ? "Języki pracy" : "Working languages"}><TagInput value={p.languages} onChange={(v) => set("languages", v)} /></Field>
          <Field label={pl ? "Język CV" : "CV language"}><Select value={p.cvLanguage} onChange={(e) => set("cvLanguage", e.target.value as SearchPreferences["cvLanguage"])}><option value="auto">{pl ? "Jak ogłoszenie" : "Same as the offer"}</option><option value="pl">Polski</option><option value="en">English</option></Select></Field>
          <Field label={pl ? "Maks. wiek oferty (dni)" : "Max. offer age (days)"}><Input type="number" min={0} max={365} value={p.maxJobAgeDays} onChange={(e) => set("maxJobAgeDays", Number(e.target.value))} /></Field>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={pl ? "Rekomendacje" : "Recommendations"} />
        <CardBody className="grid gap-4 md:grid-cols-2">
          <Field label={`${pl ? "Próg powiadomień" : "Notification threshold"}: ${p.matchThreshold}`}><input type="range" min={0} max={100} value={p.matchThreshold} onChange={(e) => set("matchThreshold", Number(e.target.value))} className="w-full" /></Field>
          <Field label={`${pl ? "Eksploracja" : "Exploration"}: ${Math.round(p.explorationRate * 100)}%`} hint={pl ? "Część ofert spoza wyuczonych preferencji – żeby system nie zamknął Cię w bańce." : "Share of offers outside learned preferences – so the system doesn't trap you in a bubble."}><input type="range" min={0} max={0.5} step={0.05} value={p.explorationRate} onChange={(e) => set("explorationRate", Number(e.target.value))} className="w-full" /></Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={pl ? "Czego system się nauczył" : "What the system has learned"}
          description={pl ? "Z Twoich akceptacji i odrzuceń. Możesz zmienić wagę, zablokować (nie będzie się zmieniać) lub usunąć." : "From your accepts and rejects. Adjust the weight, lock it (stops changing) or delete it."}
          actions={<Button size="sm" variant="outline" disabled={ai.busy} onClick={async () => setInsights(await ai.call("/api/v1/preferences/insights", { json: {}, refresh: false }))}><Sparkles className="h-3.5 w-3.5" /> {pl ? "Wnioski AI" : "AI insights"}</Button>}
        />
        <CardBody className="space-y-3">
          <ErrorText error={ai.error} />
          {insights && (
            <Alert>
              <ul className="ml-4 list-disc">{insights.insights.map((i, k) => <li key={k}>{i}</li>)}</ul>
              {insights.suggestions.length > 0 && <div className="mt-2"><p className="font-medium">{pl ? "Sugestie (nie są stosowane automatycznie)" : "Suggestions (never applied automatically)"}:</p><ul className="ml-4 list-disc">{insights.suggestions.map((s, k) => <li key={k}><code>{s.field}</code> → {s.value} – <span className="text-muted-foreground">{s.rationale}</span></li>)}</ul></div>}
            </Alert>
          )}
          {learned.length === 0 ? <p className="text-sm text-muted-foreground">{pl ? "Brak – zaakceptuj lub odrzuć kilka ofert." : "Nothing yet – accept or reject a few offers."}</p> : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">{pl ? "Wymiar" : "Dimension"}</th><th>{pl ? "Wartość" : "Value"}</th><th className="w-56">{pl ? "Waga" : "Weight"}</th><th className="text-right">n</th><th></th></tr></thead>
              <tbody>{learned.map((l) => <LearnedRow key={l.id} l={l} />)}</tbody>
            </table>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

function LearnedRow({ l }: { l: Learned }) {
  const { call, busy } = useApi();
  const [w, setW] = useState(l.weight);
  return (
    <tr className="border-t">
      <td className="py-1.5 text-xs text-muted-foreground">{l.dimension}</td>
      <td>{l.value} {l.source === "manual" && <Badge tone="outline">manual</Badge>}</td>
      <td><div className="flex items-center gap-2"><input type="range" min={-1} max={1} step={0.1} value={w} onChange={(e) => setW(Number(e.target.value))} onMouseUp={() => call(`/api/v1/learned-preferences/${l.id}`, { method: "PATCH", json: { weight: w } })} onKeyUp={() => call(`/api/v1/learned-preferences/${l.id}`, { method: "PATCH", json: { weight: w } })} aria-label={`Weight ${l.value}`} className="flex-1" /><span className={cn("w-10 text-right text-xs tabular-nums", w > 0 ? "text-emerald-600" : w < 0 ? "text-rose-600" : "")}>{w.toFixed(1)}</span></div></td>
      <td className="text-right text-xs tabular-nums">{l.evidenceCount}</td>
      <td className="text-right">
        <button aria-label={l.locked ? "Unlock" : "Lock"} disabled={busy} onClick={() => call(`/api/v1/learned-preferences/${l.id}`, { method: "PATCH", json: { locked: !l.locked } })} className="mr-1">{l.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5 text-muted-foreground" />}</button>
        <button aria-label="Delete" disabled={busy} onClick={() => call(`/api/v1/learned-preferences/${l.id}`, { method: "DELETE" })}><Trash2 className="h-3.5 w-3.5 text-muted-foreground" /></button>
      </td>
    </tr>
  );
}
