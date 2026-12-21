"use client";
import { useMemo, useState } from "react";
import { Download, Loader2, Plus, Sparkles, Star, Trash2, Upload, X } from "lucide-react";
import type { Dict } from "@/lib/i18n";
import { cn, formatDate } from "@/lib/format";
import { SKILL_CATEGORIES, SKILL_STATUSES, type SkillStatus } from "@/server/domain/types";
import { Alert, Badge, Button, Card, CardBody, CardHeader, EmptyState, Field, Input, PageHeader, Select, Textarea } from "@/components/ui/primitives";
import { AutoRefresh, Dialog, ErrorText, TagInput, useApi } from "@/components/ui/client";

interface Skill { id: string; name: string; category: string; status: SkillStatus; source: string; evidence: string | null; years: number | null; confidence: number }
interface Entry { id: string; type: string; data: Record<string, unknown>; sourceDocumentId: string | null }
interface Doc { id: string; filename: string; kind: string; sizeBytes: number; language: string | null; isPrimary: boolean; analyzedAt: string | null; createdAt: string; isDemo: boolean }
interface Data {
  profile: { headline: string | null; summary: string | null; seniority: string | null; yearsOfExperience: number | null; industries: string[]; transferableSkills: string[]; linkedinUrl: string | null; version: number; analysisState: string; analysisError: string | null; isDemo: boolean } | null;
  entries: Entry[]; skills: Skill[]; careerPaths: { id: string; title: string; rationale: string; fitScore: number; searchKeywords: string[]; isStretch: boolean }[]; documents: Doc[];
}

const STATUS_TONE: Record<SkillStatus, "green" | "blue" | "violet" | "amber" | "red"> = { confirmed: "green", document: "blue", inferred: "violet", unconfirmed: "amber", rejected: "red" };

export function ProfileClient({ t, locale, data, aiConfigured }: { t: Dict; locale: string; data: Data; aiConfigured: boolean }) {
  const pl = locale === "pl";
  const { call, busy, error } = useApi();
  const p = data.profile;
  const running = p?.analysisState === "running" || p?.analysisState === "queued";

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <AutoRefresh active={running} seconds={4} />
      <PageHeader
        title={t.nav.profile}
        description={pl ? "Master Career Profile – jedno źródło prawdy o Twoich kompetencjach. Każda umiejętność ma status i źródło." : "Master Career Profile – the single source of truth about your competences. Every skill has a status and a source."}
        actions={
          <Button disabled={busy || running || !data.documents.length || !aiConfigured} onClick={() => call("/api/v1/profile/analyze", { json: {} })} title={!aiConfigured ? "ANTHROPIC_API_KEY missing" : undefined}>
            {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} {running ? (pl ? "Analiza…" : "Analysing…") : pl ? "Analizuj profil (AI)" : "Analyse profile (AI)"}
          </Button>
        }
      />
      {p?.isDemo && <Alert tone="warn">{t.common.demo}: {pl ? "ten profil pochodzi z danych demonstracyjnych." : "this profile comes from demonstration data."}</Alert>}
      {!aiConfigured && <Alert tone="warn">{pl ? "Brak klucza ANTHROPIC_API_KEY – analiza AI jest niedostępna. Możesz uzupełniać profil ręcznie." : "ANTHROPIC_API_KEY is not set – AI analysis is unavailable. You can still edit the profile manually."}</Alert>}
      {p?.analysisState === "failed" && <Alert tone="error">{p.analysisError}</Alert>}
      <ErrorText error={error} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Documents docs={data.documents} pl={pl} t={t} linkedinUrl={p?.linkedinUrl ?? null} />
        <Card className="lg:col-span-2">
          <CardHeader title={pl ? "Podsumowanie" : "Summary"} description={p ? `v${p.version}${p.yearsOfExperience ? ` · ${p.yearsOfExperience} ${pl ? "lat doświadczenia" : "years of experience"}` : ""}` : undefined} />
          <CardBody>{p ? <SummaryForm p={p} pl={pl} /> : <EmptyState title={pl ? "Profil jeszcze nie istnieje" : "No profile yet"} description={pl ? "Wgraj CV i uruchom analizę albo dodaj dane ręcznie." : "Upload your CV and run the analysis, or add data manually."} />}</CardBody>
        </Card>
      </div>

      <SkillLedger skills={data.skills} t={t} pl={pl} />
      <Entries entries={data.entries} pl={pl} />

      {data.careerPaths.length > 0 && (
        <Card>
          <CardHeader title={pl ? "Rekomendowane ścieżki kariery" : "Recommended career paths"} description={pl ? "Słowa kluczowe ścieżek zasilają wyszukiwanie w źródłach." : "Path keywords feed the source searches."} />
          <CardBody className="grid gap-3 md:grid-cols-2">
            {data.careerPaths.map((cp) => (
              <div key={cp.id} className="rounded-md border p-3 text-sm">
                <div className="flex items-center gap-2"><span className="font-medium">{cp.title}</span><Badge tone="outline">{cp.fitScore}</Badge>{cp.isStretch && <Badge tone="blue">stretch</Badge>}<button className="ml-auto text-muted-foreground hover:text-foreground" aria-label={t.common.delete} onClick={() => call(`/api/v1/career-paths/${cp.id}`, { method: "DELETE" })}><X className="h-4 w-4" /></button></div>
                <p className="mt-1 text-xs text-muted-foreground">{cp.rationale}</p>
                <div className="mt-1.5 flex flex-wrap gap-1">{cp.searchKeywords.map((k) => <Badge key={k} tone="outline">{k}</Badge>)}</div>
              </div>
            ))}
          </CardBody>
        </Card>
      )}
    </div>
  );
}

function Documents({ docs, pl, t, linkedinUrl }: { docs: Doc[]; pl: boolean; t: Dict; linkedinUrl: string | null }) {
  const { call, busy, error } = useApi();
  const [url, setUrl] = useState(linkedinUrl ?? "");
  return (
    <Card>
      <CardHeader title={pl ? "Dokumenty" : "Documents"} description="PDF, DOCX, TXT, MD · max 8 MB" />
      <CardBody className="space-y-3">
        <form onSubmit={async (e) => { e.preventDefault(); const form = e.currentTarget; if (await call("/api/v1/documents", { form: new FormData(form) })) form.reset(); }} className="space-y-2">
          <Input name="files" type="file" multiple accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown" required aria-label={pl ? "Pliki CV" : "CV files"} />
          <Button type="submit" size="sm" disabled={busy}><Upload className="h-3.5 w-3.5" /> {pl ? "Wgraj" : "Upload"}</Button>
        </form>
        <ul className="divide-y text-sm">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center gap-2 py-1.5">
              <div className="min-w-0 flex-1">
                <p className="truncate">{d.filename} {d.isDemo && <Badge tone="violet">{t.common.demo}</Badge>}</p>
                <p className="text-[11px] text-muted-foreground">{Math.round(d.sizeBytes / 1024)} KB · {d.language ?? "?"} · {d.analyzedAt ? `${pl ? "przeanalizowany" : "analysed"} ${formatDate(d.analyzedAt, pl ? "pl" : "en")}` : pl ? "nieprzeanalizowany" : "not analysed"}</p>
              </div>
              <button title={pl ? "Główne CV (baza do dopasowań)" : "Primary CV (base for tailoring)"} onClick={() => call(`/api/v1/documents/${d.id}`, { method: "PATCH" })}><Star className={cn("h-4 w-4", d.isPrimary ? "fill-amber-400 text-amber-500" : "text-muted-foreground")} /></button>
              <a href={`/api/v1/documents/${d.id}`} aria-label="Download"><Download className="h-4 w-4 text-muted-foreground" /></a>
              <button aria-label={t.common.delete} onClick={() => call(`/api/v1/documents/${d.id}`, { method: "DELETE" })}><Trash2 className="h-4 w-4 text-muted-foreground" /></button>
            </li>
          ))}
        </ul>
        <div className="border-t pt-3">
          <Field label={pl ? "Profil LinkedIn" : "LinkedIn profile"} hint={pl ? "Zapisujemy tylko link – LinkedIn nie pozwala na automatyczne pobieranie profilu. Aby użyć danych, pobierz z LinkedIn „Zapisz jako PDF” i wgraj plik powyżej." : "Only the link is stored – LinkedIn does not allow automated profile retrieval. To use the data, download “Save to PDF” from LinkedIn and upload it above."}>
            <div className="flex gap-2"><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.linkedin.com/in/…" /><Button size="sm" variant="outline" disabled={busy} onClick={() => call("/api/v1/profile/linkedin", { method: "PUT", json: { url: url || null } })}>{t.common.save}</Button></div>
          </Field>
        </div>
        <ErrorText error={error} />
      </CardBody>
    </Card>
  );
}

function SummaryForm({ p, pl }: { p: NonNullable<Data["profile"]>; pl: boolean }) {
  const { call, busy, error } = useApi();
  const [headline, setHeadline] = useState(p.headline ?? "");
  const [summary, setSummary] = useState(p.summary ?? "");
  const [seniority, setSeniority] = useState(p.seniority ?? "");
  const [industries, setIndustries] = useState(p.industries);
  const [transferable, setTransferable] = useState(p.transferableSkills);
  return (
    <div className="space-y-3">
      <div className="grid gap-3 md:grid-cols-[1fr_180px]">
        <Field label={pl ? "Nagłówek" : "Headline"}><Input value={headline} onChange={(e) => setHeadline(e.target.value)} /></Field>
        <Field label={pl ? "Poziom" : "Seniority"}>
          <Select value={seniority} onChange={(e) => setSeniority(e.target.value)}>
            <option value="">—</option>
            {["junior", "mid", "senior", "lead", "manager", "director", "executive"].map((s) => <option key={s} value={s}>{s}</option>)}
          </Select>
        </Field>
      </div>
      <Field label={pl ? "Podsumowanie zawodowe" : "Professional summary"}><Textarea rows={4} value={summary} onChange={(e) => setSummary(e.target.value)} /></Field>
      <Field label={pl ? "Branże" : "Industries"}><TagInput value={industries} onChange={setIndustries} /></Field>
      <Field label={pl ? "Kompetencje transferowalne" : "Transferable skills"} hint={pl ? "Nie są przedstawiane w CV jako bezpośrednie doświadczenie." : "Never presented in a CV as direct experience."}><TagInput value={transferable} onChange={setTransferable} /></Field>
      <Button size="sm" disabled={busy} onClick={() => call("/api/v1/profile", { method: "PATCH", json: { headline: headline || null, summary: summary || null, seniority: seniority || null, industries, transferableSkills: transferable } })}>{pl ? "Zapisz" : "Save"}</Button>
      <ErrorText error={error} />
    </div>
  );
}

function SkillLedger({ skills, t, pl }: { skills: Skill[]; t: Dict; pl: boolean }) {
  const { call, busy, error } = useApi();
  const [filter, setFilter] = useState<SkillStatus | "all">("all");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const counts = useMemo(() => Object.fromEntries(SKILL_STATUSES.map((s) => [s, skills.filter((k) => k.status === s).length])), [skills]);
  const shown = skills.filter((s) => (filter === "all" || s.status === filter) && (!q || s.name.toLowerCase().includes(q.toLowerCase())));
  return (
    <Card>
      <CardHeader
        title={pl ? `Rejestr kompetencji (${skills.length})` : `Skill ledger (${skills.length})`}
        description={pl ? "Tylko kompetencje „Potwierdzone” i „Z dokumentów” mogą trafić do CV. „Wnioskowane” wymagają potwierdzenia." : "Only “Confirmed” and “From documents” skills may appear in a CV. “Inferred” skills need confirmation first."}
        actions={<Button size="sm" variant="outline" onClick={() => setAdding(true)}><Plus className="h-3.5 w-3.5" /> {t.common.add}</Button>}
      />
      <CardBody>
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          <button onClick={() => setFilter("all")} className={cn("rounded-full border px-2.5 py-0.5 text-xs", filter === "all" && "bg-accent")}>{pl ? "Wszystkie" : "All"} {skills.length}</button>
          {SKILL_STATUSES.map((s) => <button key={s} onClick={() => setFilter(s)} className={cn("rounded-full border px-2.5 py-0.5 text-xs", filter === s && "bg-accent")}>{t.skillStatus[s]} {counts[s]}</button>)}
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.common.search} className="ml-auto h-7 w-44" />
        </div>
        {shown.length === 0 ? <p className="text-sm text-muted-foreground">{t.common.empty}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1.5">{pl ? "Kompetencja" : "Skill"}</th><th>{pl ? "Kategoria" : "Category"}</th><th>Status</th><th>{pl ? "Źródło / dowód" : "Source / evidence"}</th><th></th></tr></thead>
              <tbody>
                {shown.map((s) => (
                  <tr key={s.id} className="border-t align-top" data-testid="skill-row">
                    <td className="py-1.5 font-medium">{s.name}{s.years ? <span className="ml-1 text-xs font-normal text-muted-foreground">{s.years}y</span> : null}</td>
                    <td className="text-xs text-muted-foreground">{s.category}</td>
                    <td>
                      <Select aria-label={`Status ${s.name}`} value={s.status} disabled={busy} onChange={(e) => call(`/api/v1/skills/${s.id}`, { method: "PATCH", json: { status: e.target.value } })} className={cn("h-7 w-40 text-xs")}>
                        {SKILL_STATUSES.map((st) => <option key={st} value={st}>{t.skillStatus[st]}</option>)}
                      </Select>
                      <Badge tone={STATUS_TONE[s.status]} className="ml-1 hidden md:inline-flex">{Math.round(s.confidence * 100)}%</Badge>
                    </td>
                    <td className="max-w-md text-xs text-muted-foreground"><span className="font-medium">{s.source}</span>{s.evidence ? ` – ${s.evidence}` : ""}</td>
                    <td className="text-right"><button aria-label={t.common.delete} onClick={() => call(`/api/v1/skills/${s.id}`, { method: "DELETE" })}><Trash2 className="h-3.5 w-3.5 text-muted-foreground" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <ErrorText error={error} />
      </CardBody>
      <Dialog open={adding} onOpenChange={setAdding} title={pl ? "Dodaj kompetencję" : "Add a skill"}>
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); if (await call("/api/v1/skills", { json: { name: fd.get("name"), category: fd.get("category"), status: "confirmed", evidence: fd.get("evidence") || null, years: fd.get("years") ? Number(fd.get("years")) : null } })) setAdding(false); }}>
          <Field label={pl ? "Nazwa" : "Name"}><Input name="name" required /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={pl ? "Kategoria" : "Category"}><Select name="category">{SKILL_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
            <Field label={pl ? "Lata" : "Years"}><Input name="years" type="number" min={0} max={60} step={0.5} /></Field>
          </div>
          <Field label={pl ? "Dowód / kontekst" : "Evidence / context"} hint={pl ? "Np. gdzie i jak używałeś tej kompetencji." : "E.g. where and how you used it."}><Textarea name="evidence" rows={2} /></Field>
          <Button type="submit" disabled={busy}>{t.common.add}</Button>
        </form>
      </Dialog>
    </Card>
  );
}

type FieldDef = { key: string; label: [string, string]; kind?: "text" | "list" | "textarea" };
const ENTRY_FIELDS: Record<string, FieldDef[]> = {
  experience: [
    { key: "title", label: ["Stanowisko", "Job title"] }, { key: "company", label: ["Firma", "Company"] }, { key: "startDate", label: ["Od (RRRR-MM)", "From (YYYY-MM)"] }, { key: "endDate", label: ["Do (puste = obecnie)", "To (empty = present)"] },
    { key: "location", label: ["Lokalizacja", "Location"] }, { key: "summary", label: ["Opis", "Summary"], kind: "textarea" }, { key: "responsibilities", label: ["Obowiązki (jeden na linię)", "Responsibilities (one per line)"], kind: "list" },
    { key: "achievements", label: ["Osiągnięcia (jedno na linię)", "Achievements (one per line)"], kind: "list" }, { key: "technologies", label: ["Technologie (jedna na linię)", "Technologies (one per line)"], kind: "list" }, { key: "industries", label: ["Branże (jedna na linię)", "Industries (one per line)"], kind: "list" },
  ],
  education: [{ key: "institution", label: ["Uczelnia", "Institution"] }, { key: "degree", label: ["Stopień", "Degree"] }, { key: "field", label: ["Kierunek", "Field"] }, { key: "startDate", label: ["Od", "From"] }, { key: "endDate", label: ["Do", "To"] }],
  certification: [{ key: "name", label: ["Nazwa", "Name"] }, { key: "issuer", label: ["Wystawca", "Issuer"] }, { key: "date", label: ["Data", "Date"] }],
  language: [{ key: "language", label: ["Język", "Language"] }, { key: "level", label: ["Poziom", "Level"] }],
  project: [{ key: "name", label: ["Nazwa", "Name"] }, { key: "role", label: ["Rola", "Role"] }, { key: "description", label: ["Opis", "Description"], kind: "textarea" }, { key: "technologies", label: ["Technologie (jedna na linię)", "Technologies (one per line)"], kind: "list" }, { key: "relatedCompany", label: ["Firma", "Company"] }],
};
const ENTRY_TYPES = Object.keys(ENTRY_FIELDS);
const TYPE_LABEL: Record<string, [string, string]> = { experience: ["Doświadczenie", "Experience"], education: ["Wykształcenie", "Education"], certification: ["Certyfikaty", "Certifications"], language: ["Języki", "Languages"], project: ["Projekty", "Projects"] };

function entryTitle(e: Entry) {
  const d = e.data as Record<string, string | null | undefined>;
  if (e.type === "experience") return `${d.title ?? ""} · ${d.company ?? ""}`;
  if (e.type === "education") return `${d.institution ?? ""}${d.degree ? ` · ${d.degree}` : ""}`;
  if (e.type === "language") return `${d.language ?? ""} – ${d.level ?? ""}`;
  return String(d.name ?? "");
}

function Entries({ entries, pl }: { entries: Entry[]; pl: boolean }) {
  const { call, busy, error } = useApi();
  const [editing, setEditing] = useState<{ id?: string; type: string; data: Record<string, unknown> } | null>(null);
  return (
    <Card>
      <CardHeader title={pl ? "Historia zawodowa i wykształcenie" : "Career history & education"} description={pl ? "Edytowane wpisy stają się ręczne i nie są nadpisywane przez kolejne analizy." : "Edited entries become manual and are never overwritten by later analyses."} actions={<Select aria-label="Add entry" value="" onChange={(e) => e.target.value && setEditing({ type: e.target.value, data: {} })} className="w-44"><option value="">+ {pl ? "Dodaj wpis" : "Add entry"}</option>{ENTRY_TYPES.map((tp) => <option key={tp} value={tp}>{TYPE_LABEL[tp][pl ? 0 : 1]}</option>)}</Select>} />
      <CardBody className="space-y-4">
        {ENTRY_TYPES.map((type) => {
          const list = entries.filter((e) => e.type === type);
          if (!list.length) return null;
          return (
            <div key={type}>
              <p className="mb-1 text-xs font-semibold uppercase text-muted-foreground">{TYPE_LABEL[type][pl ? 0 : 1]}</p>
              <ul className="divide-y rounded-md border">
                {list.map((e) => {
                  const d = e.data as Record<string, unknown>;
                  return (
                    <li key={e.id} className="flex items-start gap-2 px-3 py-2 text-sm">
                      <button className="min-w-0 flex-1 text-left" onClick={() => setEditing({ id: e.id, type: e.type, data: d })}>
                        <p className="font-medium">{entryTitle(e)}</p>
                        {"startDate" in d && <p className="text-xs text-muted-foreground">{String(d.startDate ?? "")} – {String(d.endDate ?? (pl ? "obecnie" : "present"))}</p>}
                        {Array.isArray(d.technologies) && d.technologies.length > 0 && <p className="truncate text-xs text-muted-foreground">{(d.technologies as string[]).join(", ")}</p>}
                      </button>
                      <Badge tone="outline">{e.sourceDocumentId ? (pl ? "z CV" : "from CV") : pl ? "ręczny" : "manual"}</Badge>
                      <button aria-label="Delete" onClick={() => call(`/api/v1/entries/${e.id}`, { method: "DELETE" })}><Trash2 className="h-3.5 w-3.5 text-muted-foreground" /></button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
        {entries.length === 0 && <p className="text-sm text-muted-foreground">{pl ? "Brak wpisów." : "No entries yet."}</p>}
        <ErrorText error={error} />
      </CardBody>
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)} title={editing ? TYPE_LABEL[editing.type][pl ? 0 : 1] : ""} wide>
        {editing && (
          <form className="grid gap-3 md:grid-cols-2" onSubmit={async (ev) => {
            ev.preventDefault();
            const fd = new FormData(ev.currentTarget);
            const data: Record<string, unknown> = { ...editing.data };
            for (const f of ENTRY_FIELDS[editing.type]) {
              const raw = String(fd.get(f.key) ?? "");
              data[f.key] = f.kind === "list" ? raw.split("\n").map((s) => s.trim()).filter(Boolean) : raw.trim() || null;
            }
            if (await call(editing.id ? `/api/v1/entries/${editing.id}` : "/api/v1/entries", { method: editing.id ? "PUT" : "POST", json: { type: editing.type, data } })) setEditing(null);
          }}>
            {ENTRY_FIELDS[editing.type].map((f) => {
              const v = editing.data[f.key];
              const value = Array.isArray(v) ? v.join("\n") : v == null ? "" : String(v);
              return (
                <div key={f.key} className={f.kind && f.kind !== "text" ? "md:col-span-2" : undefined}>
                  <Field label={f.label[pl ? 0 : 1]}>{f.kind === "list" || f.kind === "textarea" ? <Textarea name={f.key} rows={f.kind === "list" ? 4 : 3} defaultValue={value} /> : <Input name={f.key} defaultValue={value} />}</Field>
                </div>
              );
            })}
            <div className="md:col-span-2"><Button type="submit" disabled={busy}>{pl ? "Zapisz" : "Save"}</Button></div>
          </form>
        )}
      </Dialog>
    </Card>
  );
}
