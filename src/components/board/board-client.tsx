"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { DndContext, DragOverlay, pointerWithin, rectIntersection, type CollisionDetection, PointerSensor, KeyboardSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { Building2, Calendar, Compass, Download, ExternalLink, FileText, HelpCircle, Layers, Loader2, MapPin, Plus, Send, Sparkles, Wallet, X } from "lucide-react";
import type { BoardJob } from "@/server/application/job-service";
import { FULL_TEXT_MIN_CHARS, JOB_STATUSES, REJECTION_REASONS, type JobStatus, type RejectionReason } from "@/server/domain/types";
import type { Dict } from "@/lib/i18n";
import { cn, formatDate, formatSalary } from "@/lib/format";
import { Badge, Button, Input, Label, PageHeader, ScoreBadge, Select, Textarea } from "@/components/ui/primitives";
import { AutoRefresh, Dialog, ErrorText, useApi } from "@/components/ui/client";
import { ImportDialog } from "./import-dialog";

type Job = Omit<BoardJob, "publishedAt" | "detectedAt"> & { publishedAt: string | null; detectedAt: string };

type SyncCurrent = { name: string; startedAt: string } | null;

export function BoardClient({ jobs: initial, t, locale, filters, sync: initialSync }: { jobs: Job[]; t: Dict; locale: string; filters: Record<string, string | undefined>; sync: { active: number; autoSync: boolean; current: SyncCurrent } }) {
  const router = useRouter();
  const [jobs, setJobs] = useState(initial);
  useEffect(() => setJobs(initial), [initial]);
  const [rejecting, setRejecting] = useState<Job | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [syncActive, setSyncActive] = useState(initialSync.active);
  const [syncCurrent, setSyncCurrent] = useState<SyncCurrent>(initialSync.current);
  useEffect(() => { setSyncActive(initialSync.active); setSyncCurrent(initialSync.current); }, [initialSync]);
  // While a fetch is queued or running: poll its state and refresh the board so new offers appear.
  useEffect(() => {
    if (!syncActive) return;
    const id = setInterval(async () => {
      const r = await fetch("/api/v1/sources/sync-status", { cache: "no-store" }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      const active = Number(r?.active ?? r?.data?.active ?? 0);
      setSyncActive(active);
      setSyncCurrent(r?.current ?? r?.data?.current ?? null);
      router.refresh();
    }, 4000);
    return () => clearInterval(id);
  }, [syncActive, router]);
  async function fetchOffers() {
    setSyncActive((n) => n || 1);
    const ok = await call("/api/v1/sources/run-all", { json: {} });
    if (!ok) setSyncActive(0);
  }
  const [bulkRejecting, setBulkRejecting] = useState(false);
  const toggle = (id: string) => setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const setMany = (ids: string[], on: boolean) => setSelected((prev) => { const n = new Set(prev); for (const id of ids) { if (on) n.add(id); else n.delete(id); } return n; });
  const [importOpen, setImportOpen] = useState(false);
  const [showFiltered, setShowFiltered] = useState(false);
  const { call, error } = useApi();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));

  const visible = useMemo(() => jobs.filter((j) => showFiltered || j.analysisStatus !== "filtered_out" || j.status !== "new"), [jobs, showFiltered]);
  const filteredCount = jobs.length - visible.length;
  const waiting = jobs.filter((j) => j.analysisStatus === "pending" || j.analysisStatus === "skipped_budget" || j.analysisStatus === "failed").length;
  const pl = locale === "pl";
  const busy = jobs.some((j) => j.analysisStatus === "analyzing" || (j.analysisStatus === "pending" && j.analysisRequestedAt) || j.cvStatus === "queued" || j.cvStatus === "generating");

  async function move(job: Job, status: JobStatus, reasonCode?: RejectionReason, note?: string) {
    setJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, status } : j)));
    const ok = await call(`/api/v1/jobs/${job.id}`, { method: "PATCH", json: { status, reasonCode: reasonCode ?? null, note: note ?? null } });
    if (!ok) setJobs(initial);
  }

  async function analyzeSelectedJobs() {
    const ids = [...selected];
    setJobs((prev) => prev.map((j) => (selected.has(j.id) && j.analysisStatus !== "done" ? { ...j, analysisStatus: "pending", analysisRequestedAt: new Date() } : j)));
    setSelected(new Set());
    const ok = await call("/api/v1/jobs/analyze-selected", { json: { ids } });
    if (!ok) setJobs(initial);
    else router.refresh();
  }

  async function bulkReject(reasonCode: RejectionReason, note: string) {
    const ids = [...selected];
    setJobs((prev) => prev.map((j) => (selected.has(j.id) ? { ...j, status: "rejected" } : j)));
    setSelected(new Set());
    const ok = await call("/api/v1/jobs/bulk-status", { json: { ids, status: "rejected", reasonCode, note: note || null } });
    if (!ok) setJobs(initial);
    else router.refresh();
  }

  const [dragging, setDragging] = useState<Job | null>(null);
  function onDragEnd(e: DragEndEvent) {
    setDragging(null);
    lastDragEnd = Date.now();
    const job = jobs.find((j) => j.id === e.active.id);
    const target = e.over?.id as JobStatus | undefined;
    if (!job || !target || job.status === target) return;
    if (target === "rejected") setRejecting(job);
    else void move(job, target);
  }

  function setFilter(key: string, value: string) {
    const sp = new URLSearchParams(Object.entries(filters).filter(([, v]) => v != null) as [string, string][]);
    if (value) sp.set(key, value);
    else sp.delete(key);
    router.push(`/board?${sp.toString()}`);
  }

  return (
    <div className="flex h-[calc(100vh-3rem)] flex-col">
      <AutoRefresh active={busy} seconds={6} />
      <PageHeader
        title={t.nav.board}
        actions={
          <div className="flex flex-wrap items-center justify-end gap-2">
            {syncActive > 0 && syncCurrent && (
              <span suppressHydrationWarning className="text-xs text-muted-foreground" title={pl ? "Źródła są pobierane po kolei. LinkedIn trwa do kilkunastu minut, bo między stronami są przerwy." : "Sources are fetched one after another. LinkedIn can take over ten minutes because of the pauses between pages."}>
                {syncCurrent.name} · {pl ? "od" : "since"} {new Date(syncCurrent.startedAt).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}
              </span>
            )}
            <Button variant="outline" disabled={syncActive > 0} onClick={() => void fetchOffers()} title={pl ? "Pobiera oferty ze wszystkich włączonych źródeł" : "Fetches offers from all enabled sources"}>
              {syncActive > 0 ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {syncActive > 0 ? (pl ? `Pobieranie w toku… (${syncActive})` : `Fetching… (${syncActive})`) : pl ? "Pobierz nowe oferty" : "Fetch new offers"}
            </Button>
            {waiting > 0 && (
              <Button variant="outline" title={pl ? "Wymaga przeanalizowanego profilu; zużywa budżet AI" : "Needs an analysed profile; uses the AI budget"} onClick={() => void call("/api/v1/jobs/analyze-pending", { json: {} }).then(() => router.refresh())}>
                <Sparkles className="h-4 w-4" /> {pl ? `Analizuj wszystkie (${waiting})` : `Analyse all (${waiting})`}
              </Button>
            )}
            <Button onClick={() => setImportOpen(true)}><Plus className="h-4 w-4" /> {t.board.importOffer}</Button>
          </div>
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <form onSubmit={(e) => { e.preventDefault(); setFilter("q", String(new FormData(e.currentTarget).get("q") ?? "")); }}>
          <Input name="q" defaultValue={filters.q} placeholder={t.board.filter} className="w-56" />
        </form>
        <Select aria-label={t.board.minScore} value={filters.minScore ?? ""} onChange={(e) => setFilter("minScore", e.target.value)} className="w-36">
          <option value="">{t.board.minScore}</option>
          {[40, 50, 60, 70, 80].map((s) => <option key={s} value={s}>≥ {s}</option>)}
        </Select>
        <Select aria-label="Work model" value={filters.workModel ?? ""} onChange={(e) => setFilter("workModel", e.target.value)} className="w-36">
          <option value="">{locale === "pl" ? "Model pracy" : "Work model"}</option>
          {["remote", "hybrid", "onsite"].map((m) => <option key={m} value={m}>{m}</option>)}
        </Select>
        <Select aria-label={t.board.sort} value={filters.sort ?? "score"} onChange={(e) => setFilter("sort", e.target.value)} className="w-44">
          <option value="score">{t.board.sortScore}</option>
          <option value="detected">{t.board.sortDetected}</option>
          <option value="published">{t.board.sortPublished}</option>
          <option value="salary">{t.board.sortSalary}</option>
        </Select>
        <label className="ml-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <input type="checkbox" checked={showFiltered} onChange={(e) => setShowFiltered(e.target.checked)} /> {t.board.showFiltered} ({filteredCount})
        </label>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <input type="checkbox" checked={filters.expired === "1"} onChange={(e) => setFilter("expired", e.target.checked ? "1" : "")} /> {t.board.expired}
        </label>
      </div>
      <ErrorText error={error} />
      {selected.size > 0 && (
        <div className="mb-3 flex items-center gap-2 rounded-md border bg-card px-3 py-2 text-sm shadow-sm" role="region" aria-label={pl ? "Zaznaczone oferty" : "Selected offers"}>
          <span className="font-medium">{pl ? `Zaznaczono: ${selected.size}` : `Selected: ${selected.size}`}</span>
          <Button size="sm" variant="outline" onClick={() => void analyzeSelectedJobs()}><Sparkles className="h-4 w-4" /> {pl ? `Analizuj zaznaczone (${selected.size})` : `Analyse selected (${selected.size})`}</Button>
          <Button size="sm" variant="danger" onClick={() => setBulkRejecting(true)}>{pl ? `Odrzuć zaznaczone (${selected.size})` : `Reject selected (${selected.size})`}</Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}><X className="h-4 w-4" /> {pl ? "Odznacz" : "Clear"}</Button>
        </div>
      )}
      <DndContext sensors={sensors} collisionDetection={dropUnderPointer} onDragStart={(e) => setDragging(jobs.find((j) => j.id === e.active.id) ?? null)} onDragCancel={() => setDragging(null)} onDragEnd={onDragEnd}>
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-x-auto md:grid-cols-5">
          {JOB_STATUSES.map((status) => (
            <Column
              key={status}
              status={status}
              t={t}
              locale={locale}
              jobs={visible.filter((j) => j.status === status)}
              selectable={SELECTABLE.includes(status)}
              selectedCount={visible.filter((j) => j.status === status && selected.has(j.id)).length}
              onSelectAll={(on) => setMany(visible.filter((j) => j.status === status).map((j) => j.id), on)}
            >
              {visible.filter((j) => j.status === status).map((j) => (
                <JobCard key={j.id} job={j} t={t} locale={locale} onReject={() => setRejecting(j)} onAccept={() => move(j, "accepted")} onApplied={() => move(j, "applied")} selectable={SELECTABLE.includes(status)} selected={selected.has(j.id)} onToggle={() => toggle(j.id)} />
              ))}
            </Column>
          ))}
        </div>
        {/* Rendered outside the scrolling columns, so the card stays visible while it is dragged to any column. */}
        <DragOverlay dropAnimation={null}>
          {dragging && (
            <div className="w-64 cursor-grabbing rounded-md border border-primary bg-card p-2.5 text-sm shadow-lg">
              <p className="line-clamp-2 font-medium leading-snug">{dragging.title}</p>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">{dragging.companyName ?? "—"}</p>
            </div>
          )}
        </DragOverlay>
      </DndContext>
      <RejectDialog t={t} open={!!rejecting} description={rejecting ? `${rejecting.title} – ${rejecting.companyName ?? ""}` : undefined} onClose={() => setRejecting(null)} onSubmit={(reason, note) => { if (rejecting) void move(rejecting, "rejected", reason, note); setRejecting(null); }} />
      <RejectDialog t={t} open={bulkRejecting} description={pl ? `Odrzucasz ${selected.size} ofert. Powód trafi do uczenia preferencji.` : `Rejecting ${selected.size} offers. The reason is used to learn your preferences.`} onClose={() => setBulkRejecting(false)} onSubmit={(reason, note) => { void bulkReject(reason, note); setBulkRejecting(false); }} />
      <ImportDialog open={importOpen} onOpenChange={setImportOpen} locale={locale} />
    </div>
  );
}

/** Time of the last drop: a click right after a drag must not open the offer. */
let lastDragEnd = 0;

/** The card lands in the column under the cursor (not the one the dragged card overlaps most); keyboard drags fall back to overlap. */
const dropUnderPointer: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : rectIntersection(args);
};

/** Columns whose offers can be selected for bulk actions. */
const SELECTABLE: JobStatus[] = ["new", "pending_review"];

function Column({ status, t, locale, jobs, children, selectable, selectedCount, onSelectAll }: { status: JobStatus; t: Dict; locale: string; jobs: Job[]; children: React.ReactNode; selectable: boolean; selectedCount: number; onSelectAll: (on: boolean) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section ref={setNodeRef} aria-label={t.columns[status]} data-testid={`column-${status}`} className={cn("flex min-h-48 min-w-64 flex-col rounded-lg border bg-muted/40", isOver && "ring-2 ring-primary")}>
      <header className="border-b px-3 py-2">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            {selectable && jobs.length > 0 && (
              <input
                type="checkbox"
                aria-label={locale === "pl" ? `Zaznacz wszystkie: ${t.columns[status]}` : `Select all: ${t.columns[status]}`}
                checked={selectedCount === jobs.length}
                ref={(el) => { if (el) el.indeterminate = selectedCount > 0 && selectedCount < jobs.length; }}
                onChange={(e) => onSelectAll(e.target.checked)}
              />
            )}
            {t.columns[status]}
          </h2>
          <span className="text-xs tabular-nums text-muted-foreground">{jobs.length}</span>
        </div>
        <p className="text-[11px] text-muted-foreground">{t.columnHints[status]}</p>
      </header>
      <div className="flex-1 space-y-2 overflow-y-auto p-2">{children}</div>
    </section>
  );
}

function JobCard({ job, t, locale, onReject, onAccept, onApplied, selectable, selected, onToggle }: { job: Job; t: Dict; locale: string; onReject: () => void; onAccept: () => void; onApplied: () => void; selectable: boolean; selected: boolean; onToggle: () => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: job.id });
  const score = job.personalizedScore ?? job.overallScore;
  const salary = formatSalary(job, locale);
  return (
    <article
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      data-testid="job-card"
      className={cn("cursor-grab select-none rounded-md border bg-card p-2.5 text-sm shadow-sm active:cursor-grabbing", selected && "border-primary ring-1 ring-primary", isDragging && "opacity-40", job.availability === "expired" && "opacity-60")}
    >
      <div className="flex items-start gap-2">
        {selectable && (
          <input type="checkbox" className="mt-1 shrink-0" aria-label={`${locale === "pl" ? "Zaznacz" : "Select"}: ${job.title}`} checked={selected} onChange={onToggle} onPointerDown={(e) => e.stopPropagation()} />
        )}
        <div className="min-w-0 flex-1">
          <Link href={`/jobs/${job.id}`} draggable={false} className="line-clamp-2 font-medium leading-snug hover:underline" onClick={(e) => { if (Date.now() - lastDragEnd < 300) e.preventDefault(); }}>{job.title}</Link>
          <div className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground"><Building2 className="h-3 w-3 shrink-0" />{job.companyName ?? "—"}</div>
        </div>
        {job.analysisStatus === "done" ? <ScoreBadge score={score} size="sm" /> : <Badge tone="outline" className="shrink-0 text-[10px]" title={job.analysisError ?? undefined}>{job.analysisStatus === "pending" && !job.analysisRequestedAt ? t.board.notAnalysed : t.analysis[job.analysisStatus]}</Badge>}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        {job.locationText && <span className="flex items-center gap-1"><MapPin className="h-3 w-3" />{job.locationText}{job.workModel !== "unknown" ? ` · ${job.workModel}` : ""}</span>}
        {salary && <span className="flex items-center gap-1"><Wallet className="h-3 w-3" />{salary}</span>}
        <span className="flex items-center gap-1"><Calendar className="h-3 w-3" />{formatDate(job.publishedAt ?? job.detectedAt, locale)}</span>
        <span className="flex items-center gap-1"><Layers className="h-3 w-3" />{job.primarySource}{job.sourceCount > 1 ? ` +${job.sourceCount - 1}` : ""}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1">
        {job.isDemo && <Badge tone="violet">{t.common.demo}</Badge>}
        {job.openQuestions > 0 && <Badge tone="amber"><HelpCircle className="h-3 w-3" /> {job.openQuestions} {t.board.missing}</Badge>}
        {job.cvStatus !== "none" && <Badge tone={job.cvStatus === "ready" ? "green" : job.cvStatus === "failed" ? "red" : "blue"}><FileText className="h-3 w-3" /> {t.cvStatus[job.cvStatus]}</Badge>}
        {job.isExploration && <Badge tone="blue" title="Shown to explore beyond learned preferences"><Compass className="h-3 w-3" /> {t.board.explore}</Badge>}
        {job.availability === "expired" && <Badge tone="red">{t.board.expired}</Badge>}
        {job.salaryIsEstimate && <Badge tone="outline" title="Salary estimated by the source, not stated by the employer">~</Badge>}
        {job.primaryUrl && <a href={job.primaryUrl} target="_blank" rel="noopener noreferrer" draggable={false} className="ml-auto text-muted-foreground hover:text-foreground" aria-label="Open original offer" onPointerDown={(e) => e.stopPropagation()}><ExternalLink className="h-3.5 w-3.5" /></a>}
      </div>
      {job.status === "applied" && (
        <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px]">
          {job.appliedAt && <Badge tone="green"><Send className="h-3 w-3" /> {locale === "pl" ? "Aplikowano" : "Applied"} {formatDate(job.appliedAt, locale)}</Badge>}
          {job.descriptionLength >= FULL_TEXT_MIN_CHARS
            ? <Badge tone="outline">{locale === "pl" ? "Pełna treść" : "Full text"}</Badge>
            : <Badge tone="amber" title={job.fullTextError ?? undefined}>{locale === "pl" ? "Tylko skrót – wklej treść" : "Snippet only – paste text"}</Badge>}
        </div>
      )}
      {job.status === "accepted" && (
        <div className="mt-2" onPointerDown={(e) => e.stopPropagation()}>
          <Button size="sm" variant="outline" className="w-full" onClick={onApplied}><Send className="h-3.5 w-3.5" /> {locale === "pl" ? "Zaaplikowałem" : "I applied"}</Button>
        </div>
      )}
      {job.status === "pending_review" && (
        <div className="mt-2 flex gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
          <Button size="sm" variant="outline" className="flex-1" onClick={onAccept}>{locale === "pl" ? "Akceptuj" : "Accept"}</Button>
          <Button size="sm" variant="ghost" className="flex-1" onClick={onReject}>{t.common.reject}</Button>
        </div>
      )}
    </article>
  );
}

function RejectDialog({ t, open, description, onClose, onSubmit }: { t: Dict; open: boolean; description?: string; onClose: () => void; onSubmit: (r: RejectionReason, note: string) => void }) {
  const [reason, setReason] = useState<RejectionReason>("role_not_interesting");
  const [note, setNote] = useState("");
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()} title={t.board.rejectTitle} description={description}>
      <div className="grid grid-cols-2 gap-1.5">
        {REJECTION_REASONS.map((r) => (
          <button key={r} type="button" onClick={() => setReason(r)} className={cn("rounded-md border px-2 py-1.5 text-left text-xs", reason === r ? "border-primary bg-accent" : "hover:bg-muted")}>{t.reasons[r]}</button>
        ))}
      </div>
      <Label htmlFor="reject-note" className="mt-3">{t.board.rejectNote}</Label>
      <Textarea id="reject-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>{t.common.cancel}</Button>
        <Button variant="danger" onClick={() => { onSubmit(reason, note); setNote(""); }}>{t.common.reject}</Button>
      </div>
    </Dialog>
  );
}
