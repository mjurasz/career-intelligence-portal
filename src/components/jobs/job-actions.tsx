"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, FileText, RefreshCw, Trash2 } from "lucide-react";
import { Button, Select, Textarea } from "@/components/ui/primitives";
import { ErrorText, useApi } from "@/components/ui/client";
import type { Dict } from "@/lib/i18n";
import { JOB_STATUSES } from "@/server/domain/types";

export function JobActions({ jobId, status, t, locale }: { jobId: string; status: string; t: Dict; locale: string }) {
  const pl = locale === "pl";
  const router = useRouter();
  const { call, busy, error } = useApi();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select aria-label="Status" value={status} disabled={busy} onChange={async (e) => {
        const next = e.target.value;
        if (next === "rejected") { router.push(`/board`); return; }
        await call(`/api/v1/jobs/${jobId}`, { method: "PATCH", json: { status: next } });
      }} className="w-48">
        {JOB_STATUSES.map((s) => <option key={s} value={s} disabled={s === "rejected" && status !== "rejected"}>{t.columns[s]}</option>)}
      </Select>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => call(`/api/v1/jobs/${jobId}/analyze`, { json: {} })}><RefreshCw className="h-3.5 w-3.5" /> {pl ? "Analizuj ponownie" : "Re-analyse"}</Button>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => call(`/api/v1/jobs/${jobId}/cv`, { json: {} })}><FileText className="h-3.5 w-3.5" /> {pl ? "Generuj CV" : "Generate CV"}</Button>
      <Button variant="ghost" size="sm" disabled={busy} onClick={async () => {
        if (!confirmDelete(pl)) return;
        if (await call(`/api/v1/jobs/${jobId}`, { method: "DELETE", refresh: false })) router.push("/board");
      }} aria-label={t.common.delete}><Trash2 className="h-3.5 w-3.5" /></Button>
      <ErrorText error={error} />
    </div>
  );
}

// A native confirm is acceptable here: deletion is user-initiated and irreversible.
function confirmDelete(pl: boolean) {
  return window.confirm(pl ? "Usunąć tę ofertę z tablicy?" : "Delete this offer from the board?");
}

/** Fetches the full ad text from the offer's URL (polite import: robots.txt honoured, no CAPTCHA bypass). */
export function FetchFullTextButton({ jobId, locale }: { jobId: string; locale: string }) {
  const pl = locale === "pl";
  const { call, busy, error } = useApi();
  const [result, setResult] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" disabled={busy} onClick={async () => {
        const r = await call<{ ok: boolean; error?: string }>(`/api/v1/jobs/${jobId}/full-text`, { json: {} });
        if (r) setResult(r.ok ? (pl ? "Pobrano pełną treść." : "Full text fetched.") : (pl ? `Nie udało się pobrać automatycznie (${r.error}). Wklej treść w zakładce „Treść”.` : `Could not fetch automatically (${r.error}). Paste the text in the Description tab.`));
      }}><Download className="h-3.5 w-3.5" /> {busy ? (pl ? "Pobieranie…" : "Fetching…") : (pl ? "Pobierz pełną treść" : "Fetch full text")}</Button>
      {result && <span className="text-xs text-muted-foreground">{result}</span>}
      <ErrorText error={error} />
    </span>
  );
}

export function DescriptionEditor({ jobId, initial, locale, applied = false }: { jobId: string; initial: string; locale: string; applied?: boolean }) {
  const pl = locale === "pl";
  const [text, setText] = useState(initial);
  const [editing, setEditing] = useState(false);
  const { call, busy, error } = useApi();
  if (!editing)
    return (
      <div>
        <div className="mb-2 flex justify-end"><Button size="sm" variant="outline" onClick={() => setEditing(true)}>{pl ? "Wklej pełną treść" : "Paste full description"}</Button></div>
        <pre className="max-h-[60vh] overflow-y-auto whitespace-pre-wrap rounded-md bg-muted/50 p-3 font-sans text-sm">{initial || (pl ? "Brak treści – źródło dostarczyło tylko skrót. Wklej pełną treść, aby poprawić jakość analizy." : "No description – the source provided only a snippet. Paste the full text to improve analysis quality.")}</pre>
      </div>
    );
  return (
    <div className="space-y-2">
      <Textarea rows={16} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex gap-2">
        <Button size="sm" disabled={busy || text.length < 100} onClick={async () => { if (await call(`/api/v1/jobs/${jobId}/description`, { method: "PUT", json: { text } })) setEditing(false); }}>{applied ? (pl ? "Zapisz" : "Save") : pl ? "Zapisz i analizuj" : "Save & re-analyse"}</Button>
        <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>{pl ? "Anuluj" : "Cancel"}</Button>
      </div>
      <ErrorText error={error} />
    </div>
  );
}
