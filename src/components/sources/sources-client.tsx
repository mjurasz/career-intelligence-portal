"use client";
import { useState } from "react";
import { CheckCircle2, Pause, Play, Plus, RefreshCw, Trash2, XCircle } from "lucide-react";
import type { Dict } from "@/lib/i18n";
import { formatDateTime } from "@/lib/format";
import { Alert, Badge, Button, Card, CardBody, CardHeader, EmptyState, Field, Input, PageHeader, Select, Textarea } from "@/components/ui/primitives";
import { AutoRefresh, Dialog, ErrorText, useApi } from "@/components/ui/client";
import { PracujBrowserImport, type PracujLink } from "./pracuj-browser-import";

interface Source { id: string; type: string; name: string; enabled: boolean; config: Record<string, unknown>; hasSecrets: boolean; intervalMinutes: number; nextRunAt: string | null; lastRunAt: string | null; lastStatus: string | null; lastError: string | null; consecutiveFailures: number }
interface Run { id: string; sourceId: string; trigger: string; status: string; startedAt: string; finishedAt: string | null; fetched: number; created: number; updated: number; duplicates: number; expired: number; errors: { message: string; pageText?: string }[] }
interface Adapter { type: string; displayName: string; description: string; compliance: string; scheduled: boolean; requiresSecrets: boolean; defaultIntervalMinutes: number; experimental?: boolean }
interface Portal { portal: string; officialApi: boolean; method: string; note: string }

const EXAMPLES: Record<string, { config: unknown; secrets?: Record<string, string> }> = {
  jooble: { config: { apiHost: "pl.jooble.org", location: "Polska", queries: ["kierownik projektu IT"], useDiscoveryQueries: true, maxQueries: 6, maxPagesPerQuery: 1 }, secrets: { apiKey: "" } },
  thejobsapi_sample: { config: { title: "engineer", limit: 10 } },
  thejobsapi: { config: { title: "engineer", limit: 10 }, secrets: { apiKey: "" } },
  adzuna: { config: { country: "pl", queries: ["product manager"], useDiscoveryQueries: true, maxDaysOld: 7 }, secrets: { appId: "", appKey: "" } },
  greenhouse: { config: { boards: [{ token: "companytoken", companyName: "Company" }], locationFilter: ["Poland", "Remote"] } },
  lever: { config: { sites: [{ site: "companysite", companyName: "Company", region: "eu" }] } },
  rss: { config: { feeds: [{ url: "https://example.com/jobs.rss", companyName: "Company" }] } },
  pracuj: { config: { site: "it.pracuj.pl", location: "warszawa", radiusKm: "30", queries: ["product manager"], useDiscoveryQueries: false, searchUrls: [], maxQueries: 3, maxPagesPerQuery: 1, fetchDetails: true, maxDetailsPerRun: 15 } },
  nofluffjobs: { config: { queries: ["product manager"], useDiscoveryQueries: false, searchUrls: [], maxQueries: 3, fetchDetails: true, maxDetailsPerRun: 15 } },
  linkedin: { config: { queries: [], useDiscoveryQueries: true, locations: ["Poland"], maxDaysOld: 14, maxQueries: 4, resultsPerQuery: 30, maxDetailsPerRun: 30 } },
  linkedin_account: { config: { queries: [], useDiscoveryQueries: true, location: "Poland", datePosted: "past_week", maxQueries: 3, maxPagesPerQuery: 1, maxDetailsPerRun: 15, pauseSeconds: 20 } },
  imap_alerts: { config: { host: "imap.gmail.com", port: 993, secure: true, mailbox: "INBOX", sinceDays: 7 }, secrets: { user: "", password: "" } },
};

export function SourcesClient({ t, locale, data }: { t: Dict; locale: string; data: { sources: Source[]; runs: Run[]; adapters: Adapter[]; portals: Portal[]; autoSync: boolean; autoAnalyze: boolean; pracujLinks: PracujLink[] } }) {
  const pl = locale === "pl";
  const { call, busy, error } = useApi();
  const [editing, setEditing] = useState<{ id?: string; type: string; name: string; config: string; secrets: string; interval: number } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [riskAccepted, setRiskAccepted] = useState(false);
  const running = data.runs.some((r) => r.status === "running");
  const adapterOf = (type: string) => data.adapters.find((a) => a.type === type);

  function openNew(type: string) {
    const a = adapterOf(type)!;
    const ex = EXAMPLES[type] ?? { config: {} };
    setRiskAccepted(false);
    setEditing({ type, name: a.displayName, config: JSON.stringify(ex.config, null, 2), secrets: ex.secrets ? JSON.stringify(ex.secrets, null, 2) : "", interval: a.defaultIntervalMinutes });
  }

  async function save() {
    if (!editing) return;
    setFormError(null);
    if (!editing.id && adapterOf(editing.type)?.experimental && !riskAccepted) {
      setFormError(pl ? "Zaznacz, że rozumiesz ryzyko źródła eksperymentalnego." : "Confirm that you understand the risk of an experimental source.");
      return;
    }
    let config: unknown, secrets: Record<string, string> | null | undefined;
    try {
      config = JSON.parse(editing.config);
      secrets = editing.secrets.trim() ? JSON.parse(editing.secrets) : editing.id ? undefined : null;
    } catch {
      setFormError(pl ? "Niepoprawny JSON" : "Invalid JSON");
      return;
    }
    const payload = { name: editing.name, config, ...(secrets !== undefined ? { secrets } : {}), intervalMinutes: editing.interval };
    const ok = editing.id ? await call(`/api/v1/sources/${editing.id}`, { method: "PATCH", json: payload }) : await call("/api/v1/sources", { json: { type: editing.type, ...payload } });
    if (ok) setEditing(null);
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <AutoRefresh active={running} seconds={4} />
      <PageHeader
        title={t.nav.sources}
        description={pl ? "Oficjalne API, publiczne tablice ofert firm, RSS i Twoje e-maile z alertami. Opcjonalnie eksperymentalne scrapery Pracuj.pl, No Fluff Jobs i LinkedIn do testów, nigdy z obchodzeniem zabezpieczeń." : "Official APIs, public company job boards, RSS and your own alert e-mails. Optional experimental Pracuj.pl, No Fluff Jobs and LinkedIn scrapers for testing, never bypassing protections."}
        actions={
          <Select aria-label="Add source" value="" onChange={(e) => e.target.value && openNew(e.target.value)} className="w-56">
            <option value="">+ {pl ? "Dodaj źródło" : "Add source"}</option>
            {data.adapters.filter((a) => !a.experimental).map((a) => <option key={a.type} value={a.type}>{a.displayName}</option>)}
            <optgroup label={pl ? "Eksperymentalne (scraping)" : "Experimental (scraping)"}>
              {data.adapters.filter((a) => a.experimental).map((a) => <option key={a.type} value={a.type}>{a.displayName}</option>)}
            </optgroup>
          </Select>
        }
      />
      <ErrorText error={error} />
      <Card>
        <CardBody className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" checked={data.autoSync} disabled={busy} onChange={(e) => void call("/api/v1/sources/sync-status", { method: "PUT", json: { autoSync: e.target.checked } })} />
            {pl ? "Automatyczne pobieranie według interwałów źródeł" : "Fetch automatically on each source's interval"}
          </label>
          <span className="text-xs text-muted-foreground">
            {data.autoSync
              ? pl ? "Włączone: źródła są pobierane same, co ustawiony interwał." : "On: sources are fetched on their intervals."
              : pl ? "Wyłączone: oferty pobierasz przyciskiem „Pobierz nowe oferty” na Tablicy (albo ikoną odświeżania przy źródle)." : "Off: fetch offers with the “Fetch new offers” button on the Board (or the refresh icon of a source)."}
          </span>
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" checked={data.autoAnalyze} disabled={busy} onChange={(e) => void call("/api/v1/sources/sync-status", { method: "PUT", json: { autoAnalyze: e.target.checked } })} />
            {pl ? "Automatyczna analiza AI nowych ofert" : "Analyse new offers with AI automatically"}
          </label>
          <span className="text-xs text-muted-foreground">
            {data.autoAnalyze
              ? pl ? "Włączone: każda nowa oferta od razu trafia do analizy (zużywa budżet AI)." : "On: every new offer is analysed right away (uses the AI budget)."
              : pl ? "Wyłączone: nowe oferty czekają na Tablicy jako „Do analizy”. Przejrzyj je i uruchom analizę: „Analizuj zaznaczone” albo „Analizuj wszystkie”." : "Off: new offers wait on the Board as “Not analysed”. Review them, then use “Analyse selected” or “Analyse all”."}
          </span>
        </CardBody>
      </Card>

      <PracujBrowserImport locale={locale} links={data.pracujLinks} />

      {data.sources.length === 0 ? <EmptyState title={pl ? "Brak skonfigurowanych źródeł" : "No sources configured"} description={pl ? "Zacznij od e-maili z alertami (IMAP) i Jooble (darmowe API). Adzuna jest płatna." : "Start with alert e-mails (IMAP) and Jooble (free API). Adzuna is a paid service."} /> : (
        <div className="grid gap-3 md:grid-cols-2">
          {data.sources.map((s) => {
            const a = adapterOf(s.type);
            const runs = data.runs.filter((r) => r.sourceId === s.id).slice(0, 5);
            const pageText = runs[0]?.errors.find((e) => e.pageText)?.pageText;
            return (
              <Card key={s.id}>
                <CardHeader
                  title={<span className="flex items-center gap-2">{s.name} {a?.experimental && <Badge tone="violet">{pl ? "eksperymentalne" : "experimental"}</Badge>} {!s.enabled && <Badge tone="amber">{pl ? "wstrzymane" : "paused"}</Badge>}</span>}
                  description={data.autoSync && a?.scheduled ? `${a?.displayName ?? s.type} · ${pl ? "co" : "every"} ${s.intervalMinutes} min` : `${a?.displayName ?? s.type} · ${pl ? "ręcznie" : "manual"}`}
                  actions={
                    <div className="flex gap-1">
                      <Button size="icon" variant="ghost" aria-label={t.common.run} title={t.common.run} disabled={busy} onClick={() => call(`/api/v1/sources/${s.id}/run`, { json: {} })}><RefreshCw className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" aria-label="Toggle" title={s.enabled ? "Pause" : "Resume"} disabled={busy} onClick={() => call(`/api/v1/sources/${s.id}`, { method: "PATCH", json: { enabled: !s.enabled } })}>{s.enabled ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}</Button>
                      <Button size="icon" variant="ghost" aria-label={t.common.delete} disabled={busy} onClick={() => call(`/api/v1/sources/${s.id}`, { method: "DELETE" })}><Trash2 className="h-4 w-4" /></Button>
                    </div>
                  }
                />
                <CardBody className="space-y-2 text-sm">
                  <p className="text-xs text-muted-foreground">{pl ? "Ostatnio" : "Last run"}: {formatDateTime(s.lastRunAt, locale)} · {pl ? "następnie" : "next"}: {s.enabled && data.autoSync && a?.scheduled ? formatDateTime(s.nextRunAt, locale) : "—"}</p>
                  {s.lastError && <Alert tone="error">{s.lastError}{s.consecutiveFailures > 0 ? ` (${s.consecutiveFailures}×)` : ""}{s.type === "pracuj" && <> {pl ? "Zamiast tego użyj importu z przeglądarki na górze tej strony." : "Use the browser import at the top of this page instead."}</>}</Alert>}
                  {pageText && (
                    <details className="text-xs">
                      <summary className="cursor-pointer">{pl ? "Tekst nieodczytanej oferty (do zgłoszenia problemu)" : "Text of an offer that could not be read (to report the problem)"}</summary>
                      <p className="my-1 text-muted-foreground">{pl ? "To widoczny tekst strony oferty, bez hasła i sesji. Przed wysłaniem usuń imiona i nazwiska." : "This is the visible text of the offer page, without your password or session. Remove people's names before sending it."}</p>
                      <textarea readOnly rows={8} value={pageText} onFocus={(e) => e.target.select()} aria-label={pl ? "Tekst strony oferty" : "Offer page text"} className="w-full rounded-md border bg-background p-2 font-mono" />
                    </details>
                  )}
                  {runs.length > 0 && (
                    <table className="w-full text-xs">
                      <thead className="text-left text-muted-foreground"><tr><th>{pl ? "Start" : "Started"}</th><th>Status</th><th className="text-right">{pl ? "pobrane" : "fetched"}</th><th className="text-right">{pl ? "nowe" : "new"}</th><th className="text-right">dup</th><th className="text-right">{pl ? "wygasłe" : "expired"}</th></tr></thead>
                      <tbody>{runs.map((r) => (
                        <tr key={r.id} className="border-t" title={r.errors.map((e) => e.message).join("\n")}>
                          <td>{formatDateTime(r.startedAt, locale)} <span className="text-muted-foreground">({r.trigger})</span></td>
                          <td>{r.status === "success" ? <CheckCircle2 className="inline h-3.5 w-3.5 text-emerald-600" /> : r.status === "running" ? <RefreshCw className="inline h-3.5 w-3.5 animate-spin" /> : <XCircle className="inline h-3.5 w-3.5 text-rose-600" />} {r.status}</td>
                          <td className="text-right tabular-nums">{r.fetched}</td><td className="text-right tabular-nums">{r.created}</td><td className="text-right tabular-nums">{r.duplicates}</td><td className="text-right tabular-nums">{r.expired}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  )}
                  <Button size="sm" variant="outline" onClick={() => setEditing({ id: s.id, type: s.type, name: s.name, config: JSON.stringify(s.config, null, 2), secrets: "", interval: s.intervalMinutes })}>{t.common.edit}</Button>
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}

      <Card>
        <CardHeader title={pl ? "Status portali z wymagań" : "Status of the requested portals"} description={pl ? "Zweryfikowano w dokumentacji (grudzień 2026). Szczegóły: docs/05-job-sources.md." : "Verified against documentation (December 2026). Details: docs/05-job-sources.md."} />
        <CardBody className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2">Portal</th><th>{pl ? "Oficjalne API" : "Official API"}</th><th>{pl ? "Metoda w CIP" : "CIP method"}</th><th className="pr-4">{pl ? "Uwagi" : "Notes"}</th></tr></thead>
            <tbody>{data.portals.map((p) => <tr key={p.portal} className="border-t align-top"><td className="px-4 py-2 font-medium">{p.portal}</td><td>{p.officialApi ? <Badge tone="green">{t.common.yes}</Badge> : <Badge tone="red">{t.common.no}</Badge>}</td><td className="text-xs">{p.method}</td><td className="pr-4 text-xs text-muted-foreground">{p.note}</td></tr>)}</tbody>
          </table>
        </CardBody>
      </Card>

      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)} title={editing ? adapterOf(editing.type)?.displayName ?? editing.type : ""} description={editing ? adapterOf(editing.type)?.description : undefined} wide>
        {editing && (
          <div className="space-y-3">
            <Alert tone={adapterOf(editing.type)?.experimental ? "warn" : "info"}>{adapterOf(editing.type)?.compliance}</Alert>
            {editing.type === "linkedin_account" && (
              <Alert tone="error">{pl ? "To źródło działa na Twoim koncie LinkedIn. LinkedIn może ograniczyć albo trwale zablokować konto za automatyczne pobieranie." : "This source uses your LinkedIn account. LinkedIn can restrict or permanently ban the account for automated access."}</Alert>
            )}
            {!editing.id && adapterOf(editing.type)?.experimental && (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={riskAccepted} onChange={(e) => setRiskAccepted(e.target.checked)} />
                <span>{pl ? "Rozumiem, że to nieoficjalne źródło do testów: regulamin portalu może zabraniać automatycznego pobierania, a portal może zablokować mój adres IP. Używam go na własną odpowiedzialność i w małej skali." : "I understand this is an unofficial source for testing: the portal's terms may prohibit automated collection and it may block my IP address. I use it at my own risk and at low volume."}</span>
              </label>
            )}
            <div className="grid grid-cols-[1fr_160px] gap-3">
              <Field label={pl ? "Nazwa" : "Name"}><Input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></Field>
              {adapterOf(editing.type)?.scheduled && <Field label={pl ? "Interwał (min)" : "Interval (min)"}><Input type="number" min={30} max={10080} value={editing.interval} onChange={(e) => setEditing({ ...editing, interval: Number(e.target.value) })} /></Field>}
            </div>
            <Field label={pl ? "Konfiguracja (JSON)" : "Configuration (JSON)"}><Textarea rows={8} className="font-mono text-xs" value={editing.config} onChange={(e) => setEditing({ ...editing, config: e.target.value })} /></Field>
            {adapterOf(editing.type)?.requiresSecrets && (
              <Field label={pl ? "Sekrety (JSON) – szyfrowane AES-256-GCM, nigdy nie są zwracane" : "Secrets (JSON) – encrypted with AES-256-GCM, never returned"} hint={editing.id ? (pl ? "Zostaw puste, aby zachować obecne." : "Leave empty to keep the current ones.") : undefined}>
                <Textarea rows={4} className="font-mono text-xs" value={editing.secrets} onChange={(e) => setEditing({ ...editing, secrets: e.target.value })} autoComplete="off" />
              </Field>
            )}
            <ErrorText error={formError ?? error} />
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setEditing(null)}>{t.common.cancel}</Button><Button disabled={busy} onClick={save}><Plus className="h-4 w-4" /> {t.common.save}</Button></div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
