"use client";
import { useEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Alert, Button, Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { pracujBookmarklet } from "@/lib/pracuj-bookmarklet";

export interface PracujLink { label: string; url: string }

export function PracujBrowserImport({ locale, links }: { locale: string; links: PracujLink[] }) {
  const pl = locale === "pl";
  const ref = useRef<HTMLAnchorElement>(null);
  // React refuses javascript: URLs in JSX, so the bookmark address is set on the element.
  useEffect(() => ref.current?.setAttribute("href", pracujBookmarklet(window.location.origin)), []);
  const [clicked, setClicked] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <Card>
      <CardHeader
        title={pl ? "Pracuj.pl z Twojej przeglądarki" : "Pracuj.pl from your browser"}
        description={pl ? "Czyta stronę, którą masz otwartą, więc nie zależy od tego, czy Pracuj.pl wpuszcza aplikację." : "Reads the page you have open, so it does not depend on Pracuj.pl letting the app in."}
      />
      <CardBody className="space-y-3 text-sm">
        <ol className="list-decimal space-y-2 pl-5">
          <li>
            {pl ? "Jednorazowo przeciągnij ten przycisk na pasek zakładek (Ctrl+Shift+B pokazuje pasek):" : "Once: drag this button to your bookmarks bar (Ctrl+Shift+B shows it):"}{" "}
            <a ref={ref} data-testid="pracuj-bookmarklet" draggable onClick={(e) => { e.preventDefault(); setClicked(true); }} className="inline-flex cursor-grab rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground">
              {pl ? "Dodaj do CIP" : "Add to CIP"}
            </a>
            {clicked && (
              <Alert tone="warn" className="mt-2 space-y-2">
                <p>
                  {pl
                    ? "Ten przycisk nie działa tutaj, w portalu. Przytrzymaj go myszą i upuść na pasku zakładek, a potem kliknij go tam, będąc na stronie Pracuj.pl."
                    : "This button does nothing here in the portal. Drag it to the bookmarks bar, then click it there while you are on Pracuj.pl."}
                </p>
                <p>
                  {pl
                    ? "Nie da się przeciągnąć? Skopiuj adres, dodaj dowolną stronę do zakładek (Ctrl+D), wybierz „Więcej” lub „Edytuj” i wklej go w polu URL."
                    : "Can't drag it? Copy the address, bookmark any page (Ctrl+D), choose “More” or “Edit” and paste it into the URL field."}
                </p>
                <Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(pracujBookmarklet(window.location.origin)).then(() => setCopied(true))}>
                  {copied ? (pl ? "Skopiowano" : "Copied") : pl ? "Kopiuj adres zakładki" : "Copy bookmark address"}
                </Button>
              </Alert>
            )}
          </li>
          <li>
            {pl ? "Otwórz wyniki wyszukiwania na Pracuj.pl i kliknij zakładkę na pasku przeglądarki. Trafią do portalu wszystkie oferty z tej strony." : "Open Pracuj.pl search results and click the bookmark. All offers on that page go to the portal."}
            {links.length > 0 && (
              <span className="mt-1 flex flex-wrap gap-2">
                {links.map((l) => (
                  <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-muted">{l.label} <ExternalLink className="h-3 w-3" /></a>
                ))}
              </span>
            )}
          </li>
          <li>{pl ? "Lista zawiera skróty ofert. Żeby zapisać pełną treść, otwórz ofertę na Pracuj.pl i kliknij tę samą zakładkę." : "Results contain summaries. To save the full text, open the offer on Pracuj.pl and click the same bookmark."}</li>
        </ol>
      </CardBody>
    </Card>
  );
}
