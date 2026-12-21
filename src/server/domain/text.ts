/** Text normalisation helpers used for deduplication and skill identity. Pure functions. */

export function stripDiacritics(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "L");
}

export function collapseWhitespace(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

const SKILL_SYNONYMS: Record<string, string> = {
  js: "javascript",
  ts: "typescript",
  k8s: "kubernetes",
  "amazon web services": "aws",
  "microsoft azure": "azure",
  "google cloud platform": "gcp",
  "google cloud": "gcp",
  "sap sf": "sap successfactors",
  successfactors: "sap successfactors",
  "ms project": "microsoft project",
  pm: "project management",
  "zarzadzanie projektami": "project management",
  "zarzadzanie produktem": "product management",
  "analiza biznesowa": "business analysis",
  "architektura rozwiazan": "solution architecture",
  "architektura korporacyjna": "enterprise architecture",
  "ai": "artificial intelligence",
  "sztuczna inteligencja": "artificial intelligence",
  ml: "machine learning",
  "uczenie maszynowe": "machine learning",
  "rest api": "api design",
  "rest apis": "api design",
  apis: "api design",
};

/** Stable identity key for a competence, e.g. "Amazon Web Services" → "aws". */
export function normalizeSkillKey(name: string): string {
  const base = collapseWhitespace(
    stripDiacritics(name.toLowerCase())
      .replace(/[()[\]{}"'`]/g, " ")
      .replace(/[^a-z0-9+#./ -]/g, " ")
      .replace(/\s*\/\s*/g, " / "),
  );
  return SKILL_SYNONYMS[base] ?? base;
}

const LEGAL_SUFFIXES = [
  "sp z o o",
  "spolka z ograniczona odpowiedzialnoscia",
  "sp k",
  "sp j",
  "s a",
  "sa",
  "spolka akcyjna",
  "gmbh",
  "ag",
  "ltd",
  "limited",
  "inc",
  "llc",
  "plc",
  "bv",
  "b v",
  "group",
  "polska",
  "poland",
  "sp",
];

export function normalizeCompany(name: string | null | undefined): string {
  if (!name) return "";
  let s = " " + stripDiacritics(name.toLowerCase()).replace(/[^a-z0-9]+/g, " ") + " ";
  for (const suffix of LEGAL_SUFFIXES) {
    s = s.replace(new RegExp(` ${suffix} `, "g"), " ");
  }
  return collapseWhitespace(s);
}

export function normalizeTitle(title: string): string {
  return collapseWhitespace(
    stripDiacritics(title.toLowerCase())
      .replace(/\((k\/m|m\/k|m\/f\/d|f\/m\/d|m\/w\/d|all genders|k\/m\/x)\)/g, " ")
      .replace(/\b(k\/m|m\/k|m\/f\/d|f\/m\/d)\b/g, " ")
      .replace(/[^a-z0-9+#]+/g, " "),
  );
}

export function normalizeCity(city: string | null | undefined): string {
  if (!city) return "";
  const s = stripDiacritics(city.toLowerCase()).replace(/[^a-z ]/g, " ");
  const aliases: Record<string, string> = { warsaw: "warszawa", cracow: "krakow", krakow: "krakow", wroclaw: "wroclaw", gdansk: "gdansk", poznan: "poznan", lodz: "lodz" };
  const c = collapseWhitespace(s);
  return aliases[c] ?? c;
}

function bigrams(s: string): Map<string, number> {
  const out = new Map<string, number>();
  const t = s.replace(/\s+/g, " ");
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2);
    out.set(g, (out.get(g) ?? 0) + 1);
  }
  return out;
}

/** Sørensen–Dice coefficient on character bigrams (0..1). */
export function diceSimilarity(a: string, b: string): number {
  if (!a.length || !b.length) return 0;
  if (a === b) return 1;
  const A = bigrams(a);
  const B = bigrams(b);
  let overlap = 0;
  let total = 0;
  for (const [, n] of A) total += n;
  for (const [, n] of B) total += n;
  for (const [g, n] of A) overlap += Math.min(n, B.get(g) ?? 0);
  return total === 0 ? 0 : (2 * overlap) / total;
}

/** Strip HTML to readable plain text (used for job descriptions from APIs/RSS). */
export function htmlToText(html: string): string {
  return collapseWhitespace(
    html
      .replace(/<\s*(br|\/p|\/li|\/h[1-6]|\/div|\/tr)\s*\/?>/gi, "\n")
      .replace(/<li[^>]*>/gi, "\n• ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
      .replace(/[ \t]+\n/g, "\n"),
  ).replace(/ ?\n ?/g, "\n");
}

export function detectLanguage(text: string): "pl" | "en" | "other" {
  const sample = text.slice(0, 4000).toLowerCase();
  const pl = (sample.match(/\b(i|w|z|na|do|oraz|się|jest|dla|nie|doświadczenie|wymagania|praca|zespół|znajomość)\b/g) ?? []).length + (sample.match(/[ąćęłńóśźż]/g) ?? []).length * 0.5;
  const en = (sample.match(/\b(the|and|with|for|you|our|will|experience|requirements|team|knowledge|of|to)\b/g) ?? []).length;
  if (pl === 0 && en === 0) return "other";
  return pl > en ? "pl" : "en";
}
