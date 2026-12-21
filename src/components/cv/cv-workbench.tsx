"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { diffWords } from "diff";
import { Check, Download, Eye, History, PencilLine, RotateCcw, Sparkles, X } from "lucide-react";
import type { CvChange, CvDocument, CvSection } from "@/server/domain/types";
import type { Dict } from "@/lib/i18n";
import { cn, formatDateTime } from "@/lib/format";
import { Alert, Badge, Button, Card, CardBody, CardHeader, Select, Textarea } from "@/components/ui/primitives";
import { Dialog, ErrorText, useApi } from "@/components/ui/client";

interface VersionView {
  id: string; jobId: string | null; versionNumber: number; status: string; language: string; template: string; base: CvDocument; changes: CvChange[];
  rejectedByValidator: { change: unknown; reason: string }[]; model: string | null; promptVersion: string | null; createdBy: string; createdAt: string;
}

const OP_LABEL: Record<string, [string, string]> = {
  replace_section_text: ["Przeredagowanie sekcji", "Section rewrite"],
  replace_bullet: ["Przeredagowanie punktu", "Bullet rewrite"],
  add_bullet: ["Nowy punkt", "New bullet"],
  remove_bullet: ["Usunięcie punktu", "Removed bullet"],
  reorder_bullets: ["Zmiana kolejności punktów", "Bullet order"],
  reorder_items: ["Zmiana kolejności pozycji", "Item order"],
  reorder_sections: ["Zmiana kolejności sekcji", "Section order"],
  replace_headline: ["Nagłówek", "Headline"],
};

export function WordDiff({ before, after }: { before: string | null; after: string | null }) {
  const parts = diffWords(before ?? "", after ?? "");
  return <span>{parts.map((p, i) => <span key={i} className={p.added ? "diff-ins" : p.removed ? "diff-del" : undefined}>{p.value}</span>)}</span>;
}

export function CvWorkbench({ t, locale, version, rendered, versions, job }: { t: Dict; locale: string; version: VersionView; rendered: CvDocument; versions: { id: string; versionNumber: number; status: string; createdBy: string; createdAt: string }[]; job: { id: string; title: string; companyName: string | null; isDemo: boolean } | null }) {
  const pl = locale === "pl";
  const router = useRouter();
  const { call, busy, error } = useApi();
  const [editing, setEditing] = useState<{ op: "replace_bullet" | "replace_section_text" | "add_bullet" | "remove_bullet" | "replace_headline"; sectionId: string | null; itemId: string | null; bulletId: string | null; text: string; label: string } | null>(null);
  const [preview, setPreview] = useState<"optimized" | "original" | null>(null);
  const [regenSection, setRegenSection] = useState<string>("");
  const base = `/api/v1/cv/${version.id}`;
  const labelOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const sec of version.base.sections) {
      m.set(sec.id, sec.title);
      for (const it of sec.items) {
        m.set(it.id, [it.title, it.organization].filter(Boolean).join(" · "));
        for (const b of it.bullets) m.set(b.id, b.text.length > 60 ? `${b.text.slice(0, 60)}…` : b.text);
      }
    }
    return m;
  }, [version.base]);

  const aiChanges = version.changes.filter((c) => c.origin === "ai");
  const userChanges = version.changes.filter((c) => c.origin === "user" && c.status === "accepted");
  const proposed = aiChanges.filter((c) => c.status === "proposed").length;
  const changedTargets = useMemo(() => new Set(version.changes.filter((c) => c.status === "accepted").map((c) => c.bulletId ?? c.itemId ?? c.sectionId ?? "header")), [version.changes]);

  const setStatus = (changeId: string, status: "accepted" | "rejected" | "proposed") => call(base, { method: "PATCH", json: { action: "status", changeId, status } });

  return (
    <div className="mx-auto max-w-[1500px]">
      {job && <Link href={`/jobs/${job.id}`} className="text-xs text-muted-foreground hover:underline">← {job.title}{job.companyName ? ` – ${job.companyName}` : ""}</Link>}
      <div className="mt-2 mb-3 flex flex-wrap items-center gap-2">
        <h1 className="mr-2 text-xl font-semibold tracking-tight">{pl ? "Porównanie CV" : "CV comparison"} · v{version.versionNumber}</h1>
        <Badge tone={version.status === "final" ? "green" : version.status === "superseded" ? "outline" : "blue"}>{version.status}</Badge>
        <Badge tone="outline">{version.language.toUpperCase()}</Badge>
        {job?.isDemo && <Badge tone="violet">{t.common.demo}</Badge>}
        <span className="text-xs text-muted-foreground">{version.model ?? "—"} · {version.promptVersion ?? ""} · {formatDateTime(version.createdAt, locale)}</span>
      </div>

      <Alert tone="info" className="mb-3">
        {pl
          ? "Oryginalne CV nie jest modyfikowane. Każda zmiana ma uzasadnienie i wymaga Twojej akceptacji. Zmiany bez potwierdzenia w profilu (np. niepotwierdzone umiejętności, liczby) są automatycznie odrzucane. Aplikacje nigdy nie są wysyłane automatycznie."
          : "Your original CV is never modified. Every change is justified and needs your approval. Changes not backed by your profile (unconfirmed skills, invented numbers) are rejected automatically. Applications are never sent automatically."}
      </Alert>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={busy || proposed === 0} onClick={() => setStatus("all", "accepted")}><Check className="h-3.5 w-3.5" /> {pl ? `Akceptuj wszystkie (${proposed})` : `Accept all (${proposed})`}</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => setStatus("all", "rejected")}><X className="h-3.5 w-3.5" /> {pl ? "Odrzuć wszystkie" : "Reject all"}</Button>
        <span className="mx-1 h-5 w-px bg-border" />
        <Select aria-label="Section to regenerate" value={regenSection} onChange={(e) => setRegenSection(e.target.value)} className="w-48">
          <option value="">{pl ? "Całe CV" : "Whole CV"}</option>
          {version.base.sections.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
        </Select>
        <Button size="sm" variant="outline" disabled={busy || !version.jobId} onClick={async () => { const r = await call<{ id: string }>(`${base}/regenerate`, { json: { sectionId: regenSection || null }, refresh: false }); if (r) router.push(`/cv/${r.id}`); }}><Sparkles className="h-3.5 w-3.5" /> {pl ? "Wygeneruj ponownie" : "Regenerate"}</Button>
        <span className="mx-1 h-5 w-px bg-border" />
        <Select aria-label="Template" value={version.template} onChange={(e) => call(base, { method: "PATCH", json: { action: "template", template: e.target.value } })} className="w-36">
          <option value="classic">Classic (ATS)</option>
          <option value="compact">Compact (ATS)</option>
        </Select>
        <Button size="sm" variant="outline" onClick={() => setPreview("optimized")}><Eye className="h-3.5 w-3.5" /> {pl ? "Podgląd" : "Preview"}</Button>
        {(["pdf", "docx", "md"] as const).map((f) => (
          <a key={f} href={`${base}/export?format=${f}`} className="inline-flex h-8 items-center gap-1 rounded-md border px-2.5 text-xs font-medium hover:bg-muted"><Download className="h-3.5 w-3.5" /> {f.toUpperCase()}</a>
        ))}
        <Button size="sm" variant="secondary" disabled={busy || !version.jobId} onClick={async () => { const r = await call<{ id: string }>(`${base}/snapshot`, { json: { status: "final" }, refresh: false }); if (r) router.push(`/cv/${r.id}`); }}>{pl ? "Zapisz jako finalną" : "Save as final"}</Button>
      </div>
      <ErrorText error={error} />

      <div className="grid gap-3 xl:grid-cols-[1fr_1fr_420px]">
        <Card className="min-w-0">
          <CardHeader title={pl ? "Oryginał" : "Original"} description={pl ? "Tylko do odczytu" : "Read-only"} />
          <CardBody><CvView cv={version.base} /></CardBody>
        </Card>
        <Card className="min-w-0">
          <CardHeader title={pl ? "Wersja zoptymalizowana" : "Optimised version"} description={pl ? "Kliknij ołówek, aby edytować ręcznie" : "Click the pencil to edit manually"} />
          <CardBody><CvView cv={rendered} highlight={changedTargets} onEdit={(e) => setEditing(e)} pl={pl} /></CardBody>
        </Card>
        <div className="space-y-3">
          <Card>
            <CardHeader title={pl ? `Proponowane zmiany (${aiChanges.length})` : `Proposed changes (${aiChanges.length})`} />
            <CardBody className="space-y-2">
              {aiChanges.length === 0 && <p className="text-sm text-muted-foreground">{pl ? "Brak zmian." : "No changes."}</p>}
              {aiChanges.map((c) => (
                <div key={c.id} data-testid="cv-change" className={cn("rounded-md border p-2.5 text-sm", c.status === "accepted" && "border-emerald-500/50 bg-emerald-500/5", c.status === "rejected" && "opacity-60")}>
                  <div className="mb-1 flex items-center gap-1.5">
                    <Badge tone="outline">{OP_LABEL[c.op]?.[pl ? 0 : 1] ?? c.op}</Badge>
                    <Badge tone={c.status === "accepted" ? "green" : c.status === "rejected" ? "red" : "blue"}>{c.status}</Badge>
                  </div>
                  {c.order ? <div><p className="text-xs text-muted-foreground">{pl ? "Nowa kolejność" : "New order"}:</p><ol className="ml-4 list-decimal text-xs">{c.order.map((id) => <li key={id}>{labelOf.get(id) ?? id}</li>)}</ol></div> : <p className="leading-relaxed"><WordDiff before={c.before} after={c.after} /></p>}
                  <p className="mt-1.5 text-xs text-muted-foreground"><strong>{pl ? "Uzasadnienie" : "Why"}:</strong> {c.justification}</p>
                  {c.requirementTexts.length > 0 && <p className="text-xs text-muted-foreground"><strong>{pl ? "Wymagania" : "Requirements"}:</strong> {c.requirementTexts.join("; ")}</p>}
                  {c.factRefs.length > 0 && <p className="text-xs text-muted-foreground"><strong>{pl ? "Oparte na" : "Based on"}:</strong> {c.factRefs.join("; ")}</p>}
                  <div className="mt-2 flex gap-1.5">
                    <Button size="sm" variant={c.status === "accepted" ? "default" : "outline"} disabled={busy} onClick={() => setStatus(c.id, c.status === "accepted" ? "proposed" : "accepted")}><Check className="h-3.5 w-3.5" /> {pl ? "Akceptuj" : "Accept"}</Button>
                    <Button size="sm" variant={c.status === "rejected" ? "danger" : "ghost"} disabled={busy} onClick={() => setStatus(c.id, c.status === "rejected" ? "proposed" : "rejected")}><X className="h-3.5 w-3.5" /> {t.common.reject}</Button>
                  </div>
                </div>
              ))}
            </CardBody>
          </Card>
          {userChanges.length > 0 && (
            <Card><CardHeader title={pl ? "Twoje ręczne zmiany" : "Your manual edits"} /><CardBody className="space-y-1.5 text-sm">{userChanges.map((c) => <p key={c.id}><Badge tone="outline">{OP_LABEL[c.op]?.[pl ? 0 : 1]}</Badge> {c.after ?? (pl ? "(usunięte)" : "(removed)")}</p>)}</CardBody></Card>
          )}
          {version.rejectedByValidator.length > 0 && (
            <Card>
              <CardHeader title={pl ? `Zablokowane przez walidator (${version.rejectedByValidator.length})` : `Blocked by the validator (${version.rejectedByValidator.length})`} description={pl ? "AI zaproponowało te zmiany, ale nie mają potwierdzenia w Twoim profilu. Potwierdź umiejętność w profilu lub w pytaniach, a potem wygeneruj ponownie." : "The AI proposed these, but they are not backed by your profile. Confirm the skill in your profile or questions, then regenerate."} />
              <CardBody className="space-y-2 text-xs">
                {version.rejectedByValidator.map((r, i) => {
                  const ch = r.change as Partial<CvChange>;
                  return <div key={i} className="rounded border border-dashed p-2"><p className="line-through opacity-70">{ch.after ?? ch.op}</p><p className="mt-1 text-rose-600 dark:text-rose-400">{r.reason}</p></div>;
                })}
                <Link href="/profile" className="inline-block text-xs underline">{pl ? "Przejdź do profilu" : "Go to profile"}</Link>
              </CardBody>
            </Card>
          )}
          {versions.length > 0 && (
            <Card>
              <CardHeader title={<span className="flex items-center gap-1.5"><History className="h-4 w-4" /> {pl ? "Historia wersji" : "Version history"}</span>} />
              <CardBody className="space-y-1 text-sm">
                {versions.map((x) => (
                  <div key={x.id} className="flex items-center gap-2">
                    <Link href={`/cv/${x.id}`} className={cn("flex-1 hover:underline", x.id === version.id && "font-semibold")}>v{x.versionNumber} · {x.createdBy} · {formatDateTime(x.createdAt, locale)}</Link>
                    <Badge tone={x.status === "final" ? "green" : "outline"}>{x.status}</Badge>
                    {x.id !== version.id && <Button size="sm" variant="ghost" title={pl ? "Przywróć jako nową wersję" : "Restore as a new version"} disabled={busy} onClick={async () => { const r = await call<{ id: string }>(`/api/v1/cv/${x.id}/snapshot`, { json: { status: "draft" }, refresh: false }); if (r) router.push(`/cv/${r.id}`); }}><RotateCcw className="h-3.5 w-3.5" /></Button>}
                  </div>
                ))}
              </CardBody>
            </Card>
          )}
        </div>
      </div>

      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)} title={pl ? "Edycja ręczna" : "Manual edit"} description={editing?.label}>
        {editing && (
          <div className="space-y-3">
            {editing.op !== "remove_bullet" && <Textarea rows={5} value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} />}
            <p className="text-xs text-muted-foreground">{pl ? "Ręczne edycje są Twoją odpowiedzialnością i nie przechodzą przez walidator AI." : "Manual edits are your own wording and are not run through the AI validator."}</p>
            <div className="flex justify-between gap-2">
              {editing.bulletId && editing.op === "replace_bullet" ? <Button variant="danger" size="sm" disabled={busy} onClick={async () => { if (await call(base, { method: "PATCH", json: { action: "edit", op: "remove_bullet", sectionId: editing.sectionId, itemId: editing.itemId, bulletId: editing.bulletId, text: null } })) setEditing(null); }}>{pl ? "Usuń punkt" : "Remove bullet"}</Button> : <span />}
              <div className="flex gap-2">
                <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>{t.common.cancel}</Button>
                <Button size="sm" disabled={busy || !editing.text.trim()} onClick={async () => { if (await call(base, { method: "PATCH", json: { action: "edit", op: editing.op, sectionId: editing.sectionId, itemId: editing.itemId, bulletId: editing.bulletId, text: editing.text } })) setEditing(null); }}>{t.common.save}</Button>
              </div>
            </div>
          </div>
        )}
      </Dialog>

      <Dialog open={!!preview} onOpenChange={(v) => !v && setPreview(null)} title={pl ? "Podgląd PDF" : "PDF preview"} wide>
        <div className="mb-2 flex gap-2">
          <Button size="sm" variant={preview === "optimized" ? "default" : "outline"} onClick={() => setPreview("optimized")}>{pl ? "Zoptymalizowane" : "Optimised"}</Button>
          <Button size="sm" variant={preview === "original" ? "default" : "outline"} onClick={() => setPreview("original")}>{pl ? "Oryginał" : "Original"}</Button>
        </div>
        {preview && <iframe title="CV preview" src={`${base}/export?format=pdf&inline=1&which=${preview}&v=${version.template}`} className="h-[70vh] w-full rounded border" />}
      </Dialog>
    </div>
  );
}

type EditTarget = { op: "replace_bullet" | "replace_section_text" | "add_bullet" | "replace_headline"; sectionId: string | null; itemId: string | null; bulletId: string | null; text: string; label: string };

function EditBtn({ onClick }: { onClick: () => void }) {
  return <button type="button" onClick={onClick} aria-label="Edit" className="ml-1 inline-flex align-middle text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground focus:opacity-100"><PencilLine className="h-3.5 w-3.5" /></button>;
}

function CvView({ cv, highlight, onEdit, pl }: { cv: CvDocument; highlight?: Set<string>; onEdit?: (e: EditTarget) => void; pl?: boolean }) {
  const hl = (id: string) => highlight?.has(id) && "rounded bg-emerald-500/10 ring-1 ring-emerald-500/30";
  return (
    <div className="space-y-4 text-sm leading-relaxed">
      <div>
        <p className="text-base font-semibold">{cv.header.fullName}</p>
        {cv.header.headline && <p className={cn("group text-muted-foreground", hl("header"))}>{cv.header.headline}{onEdit && <EditBtn onClick={() => onEdit({ op: "replace_headline", sectionId: null, itemId: null, bulletId: null, text: cv.header.headline ?? "", label: "Headline" })} />}</p>}
        {cv.header.contactLine && <p className="text-xs text-muted-foreground">{cv.header.contactLine}</p>}
      </div>
      {cv.sections.map((s) => <SectionView key={s.id} s={s} hl={hl} onEdit={onEdit} pl={pl} />)}
    </div>
  );
}

function SectionView({ s, hl, onEdit, pl }: { s: CvSection; hl: (id: string) => string | false | undefined; onEdit?: (e: EditTarget) => void; pl?: boolean }) {
  return (
    <section>
      <h3 className="mb-1 border-b pb-0.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{s.title}</h3>
      {s.text && <p className={cn("group whitespace-pre-wrap", hl(s.id))}>{s.text}{onEdit && <EditBtn onClick={() => onEdit({ op: "replace_section_text", sectionId: s.id, itemId: null, bulletId: null, text: s.text ?? "", label: s.title })} />}</p>}
      {s.items.map((it) => (
        <div key={it.id} className={cn("mt-1.5", hl(it.id))}>
          {(it.title || it.organization) && (
            <p className="font-medium">{[it.title, it.organization].filter(Boolean).join(" · ")}{(it.startDate || it.endDate) && <span className="ml-1 text-xs font-normal text-muted-foreground">{it.startDate ?? ""} – {it.endDate ?? ""}</span>}</p>
          )}
          {it.text && <p className="text-muted-foreground">{it.text}</p>}
          {it.bullets.length > 0 && (
            <ul className="ml-4 list-disc">
              {it.bullets.map((b) => (
                <li key={b.id} className={cn("group", hl(b.id))}>{b.text}{onEdit && <EditBtn onClick={() => onEdit({ op: "replace_bullet", sectionId: s.id, itemId: it.id, bulletId: b.id, text: b.text, label: `${s.title} · ${it.title ?? ""}` })} />}</li>
              ))}
            </ul>
          )}
          {onEdit && <button type="button" className="ml-4 text-[11px] text-muted-foreground hover:underline" onClick={() => onEdit({ op: "add_bullet", sectionId: s.id, itemId: it.id, bulletId: null, text: "", label: `${s.title} · ${it.title ?? ""}` })}>+ {pl ? "dodaj punkt" : "add bullet"}</button>}
        </div>
      ))}
    </section>
  );
}
