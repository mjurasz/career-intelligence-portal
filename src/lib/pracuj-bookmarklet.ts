/**
 * Pracuj.pl browser import: a bookmark the user clicks on a Pracuj.pl page they have open.
 *
 * It reads the data of that one page (search results or a single offer) and opens CIP with it.
 * The data travels in the URL fragment, gzip + base64url, because Pracuj.pl sends
 * `Cross-Origin-Opener-Policy: same-origin`, which rules out postMessage. A fragment is never sent
 * to a server, and opening CIP as a normal page keeps its session cookie and CSRF check unchanged.
 */
export const IMPORT_PATH = "/import/pracuj";

/** Runs on pracuj.pl. Must stay self-contained: it is serialised into the bookmark. */
const SOURCE = String.raw`(async () => {
  const app = __APP__;
  if (!/(^|\.)pracuj\.pl$/.test(location.hostname)) { alert('Otwórz najpierw wyniki wyszukiwania albo ofertę na Pracuj.pl.'); return; }
  const w = window.open('about:blank', '_blank');
  if (!w) { alert('Przeglądarka zablokowała nowe okno. Zezwól pracuj.pl na wyskakujące okna i kliknij jeszcze raz.'); return; }
  try {
    const read = (doc) => {
      const el = doc.getElementById('__NEXT_DATA__');
      const queries = el ? JSON.parse(el.textContent).props.pageProps.dehydratedState.queries : [];
      const data = {};
      for (const q of queries) if (['jobOffers', 'positionedJobOffers', 'jobOffer'].includes(q.queryKey[0]) && q.state.data) data[q.queryKey[0]] = q.state.data;
      return Object.keys(data).length ? data : null;
    };
    let data = null;
    try {
      const r = await fetch(location.href);
      if (r.ok) data = read(new DOMParser().parseFromString(await r.text(), 'text/html'));
    } catch (e) {}
    data = data || read(document);
    if (!data) throw new Error('na tej stronie nie ma danych ofert');
    const gz = new Blob([JSON.stringify({ url: location.href, data })]).stream().pipeThrough(new CompressionStream('gzip'));
    const bytes = new Uint8Array(await new Response(gz).arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
    w.location.href = app + '#' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch (e) { w.close(); alert('CIP: nie udało się odczytać strony (' + e.message + ').'); }
})()`;

export function pracujBookmarklet(origin: string): string {
  const code = SOURCE.replace("__APP__", () => JSON.stringify(origin + IMPORT_PATH)).replace(/\n\s*/g, " ");
  return `javascript:${encodeURIComponent(code)}`;
}

export interface PracujCapture {
  url: string;
  data: { jobOffers?: { groupedOffers?: unknown[] } | null; positionedJobOffers?: { groupedOffers?: unknown[] } | null; jobOffer?: { attributes?: { jobTitle?: string } } | null };
}

const MAX_CAPTURE_BYTES = 5 * 1024 * 1024;

export async function decodeCapture(fragment: string): Promise<PracujCapture> {
  const bin = atob(fragment.replace(/^#/, "").replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  for (let size = 0; ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_CAPTURE_BYTES) throw new Error("Capture too large");
    chunks.push(value as Uint8Array<ArrayBuffer>);
  }
  const parsed = JSON.parse(await new Blob(chunks).text()) as PracujCapture;
  if (typeof parsed?.url !== "string" || !parsed.data) throw new Error("Invalid capture");
  return parsed;
}
