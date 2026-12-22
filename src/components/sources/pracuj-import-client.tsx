"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Alert, Button, Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { ErrorText, useApi } from "@/components/ui/client";
import { decodeCapture, type PracujCapture } from "@/lib/pracuj-bookmarklet";

interface Stats { fetched: number; created: number; updated: number; duplicates: number; reposted: number }

/** Shows what the bookmark captured; nothing is saved until the user confirms (any site could link here). */
export function PracujImportClient({ locale }: { locale: string }) {
  const pl = locale === "pl";
  const { call, busy, error } = useApi();
  const [capture, setCapture] = useState<PracujCapture | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const fragment = window.location.hash;
    decodeCapture(fragment)
      .then((c) => {
        setCapture(c);
        window.history.replaceState(null, "", window.location.pathname);
      })
      .catch(() => setInvalid(true));
  }, []);

  const offer = capture?.data.jobOffer?.attributes?.jobTitle;
  const count = (capture?.data.jobOffers?.groupedOffers?.length ?? 0) + (capture?.data.positionedJobOffers?.groupedOffers?.length ?? 0);

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={pl ? "Import z Pracuj.pl" : "Pracuj.pl import"} />
      <Card>
        <CardBody className="space-y-3 text-sm">
          {invalid && <Alert tone="error">{pl ? "Brak danych do importu. Otwórz stronę na Pracuj.pl i kliknij zakładkę „Dodaj do CIP”." : "Nothing to import. Open a Pracuj.pl page and click the “Add to CIP” bookmark."}</Alert>}
          {capture && !stats && (
            <>
              <p className="font-medium">{offer ? (pl ? `Pełna treść oferty: ${offer}` : `Full offer: ${offer}`) : pl ? `Oferty na stronie: ${count}` : `Offers on the page: ${count}`}</p>
              <p className="break-all text-xs text-muted-foreground">{capture.url}</p>
              <Button autoFocus disabled={busy} onClick={async () => setStats(await call<Stats>("/api/v1/jobs/import", { json: { mode: "pracuj_page", ...capture } }))}>{busy ? "…" : pl ? "Importuj" : "Import"}</Button>
            </>
          )}
          {stats && (
            <>
              <Alert>{pl ? `Gotowe. Nowe: ${stats.created}, zaktualizowane: ${stats.updated}, duplikaty z innych źródeł: ${stats.duplicates + stats.reposted}.` : `Done. New: ${stats.created}, updated: ${stats.updated}, duplicates from other sources: ${stats.duplicates + stats.reposted}.`}</Alert>
              <Link href="/board" className="text-primary underline">{pl ? "Przejdź na Tablicę" : "Go to the Board"}</Link>
            </>
          )}
          <ErrorText error={error} />
        </CardBody>
      </Card>
    </div>
  );
}
