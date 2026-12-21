"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input, Textarea, Alert } from "@/components/ui/primitives";
import { Dialog, ErrorText, Tabs, useApi } from "@/components/ui/client";

type ImportResult = { jobId?: string; created?: number; duplicates?: number; parsed?: number; portal?: string | null; [k: string]: unknown };

export function ImportDialog({ open, onOpenChange, locale }: { open: boolean; onOpenChange: (v: boolean) => void; locale: string }) {
  const pl = locale === "pl";
  const router = useRouter();
  const { call, busy, error } = useApi();
  const [result, setResult] = useState<string | null>(null);

  async function done(r: ImportResult | null) {
    if (!r) return;
    setResult(pl ? "Zaimportowano. Analiza AI została zaplanowana." : "Imported. AI analysis has been queued.");
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) setResult(null); }} title={pl ? "Dodaj ofertę" : "Add a job offer"} description={pl ? "Dla portali bez oficjalnego API (Pracuj.pl, No Fluff Jobs, Bulldogjob, LinkedIn) użyj linku, wklejonej treści lub e-maila z alertem." : "For portals without an official API (Pracuj.pl, No Fluff Jobs, Bulldogjob, LinkedIn) use a link, pasted text or an alert e-mail."} wide>
      <Tabs
        tabs={[
          {
            value: "url",
            label: "URL",
            content: (
              <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); await done(await call<ImportResult>("/api/v1/jobs/import", { json: { mode: "url", url: fd.get("url") } })); }}>
                <Field label={pl ? "Adres oferty" : "Offer URL"} hint={pl ? "Pobieramy stronę jednorazowo, respektując robots.txt. LinkedIn jest zablokowany regulaminem – wklej treść ręcznie." : "The page is fetched once, honouring robots.txt. LinkedIn is blocked by its terms – paste the text instead."}>
                  <Input name="url" type="url" required placeholder="https://…" />
                </Field>
                <Button type="submit" disabled={busy}>{busy ? "…" : pl ? "Importuj" : "Import"}</Button>
              </form>
            ),
          },
          {
            value: "text",
            label: pl ? "Wklej treść" : "Paste text",
            content: (
              <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); await done(await call<ImportResult>("/api/v1/jobs/import", { json: { mode: "text", title: fd.get("title"), companyName: fd.get("company") || null, url: fd.get("url") || "", location: fd.get("location") || null, text: fd.get("text") } })); }}>
                <div className="grid grid-cols-2 gap-3">
                  <Field label={pl ? "Stanowisko" : "Job title"}><Input name="title" required minLength={2} /></Field>
                  <Field label={pl ? "Firma" : "Company"}><Input name="company" /></Field>
                  <Field label={pl ? "Lokalizacja" : "Location"}><Input name="location" /></Field>
                  <Field label={pl ? "Link (opcjonalnie)" : "Link (optional)"}><Input name="url" type="url" /></Field>
                </div>
                <Field label={pl ? "Treść ogłoszenia" : "Offer text"}><Textarea name="text" rows={8} required minLength={100} /></Field>
                <Button type="submit" disabled={busy}>{busy ? "…" : pl ? "Dodaj" : "Add"}</Button>
              </form>
            ),
          },
          {
            value: "eml",
            label: pl ? "E-mail z alertem (.eml)" : "Alert e-mail (.eml)",
            content: (
              <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); await done(await call<ImportResult>("/api/v1/jobs/import", { form: new FormData(e.currentTarget) })); }}>
                <Field label={pl ? "Plik .eml" : ".eml file"} hint={pl ? "Zapisz e-mail z alertem portalu (Pracuj.pl, NFJ, Bulldogjob, LinkedIn) jako .eml. Automatyczny odczyt skrzynki skonfigurujesz w Źródłach (IMAP)." : "Save a portal alert e-mail (Pracuj.pl, NFJ, Bulldogjob, LinkedIn) as .eml. Configure automatic mailbox reading in Sources (IMAP)."}>
                  <Input name="file" type="file" accept=".eml,message/rfc822" required />
                </Field>
                <Button type="submit" disabled={busy}>{busy ? "…" : pl ? "Importuj" : "Import"}</Button>
              </form>
            ),
          },
        ]}
      />
      <ErrorText error={error} />
      {result && <Alert className="mt-3">{result}</Alert>}
    </Dialog>
  );
}
