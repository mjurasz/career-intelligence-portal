/** Shared, format-independent layout rules for exported CVs (PDF and DOCX use the same structure). */
import type { CvDocument, CvItem, CvSection } from "@/server/domain/types";

const MONTHS = {
  pl: ["sty", "lut", "mar", "kwi", "maj", "cze", "lip", "sie", "wrz", "paź", "lis", "gru"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
};

/** "2019-02" → "lut 2019" / "Feb 2019"; "2019" stays; anything else is kept as written. */
export function formatCvDate(value: string | null | undefined, lang: CvDocument["language"]): string | null {
  if (!value?.trim()) return null;
  const m = value.trim().match(/^(\d{4})-(\d{1,2})$/);
  if (!m) return value.trim();
  const month = Number(m[2]);
  return month >= 1 && month <= 12 ? `${MONTHS[lang === "pl" ? "pl" : "en"][month - 1]} ${m[1]}` : value.trim();
}

/** Date range of an item; a single date when start = end; "obecnie"/"present" for open-ended experience. */
export function dateRange(item: CvItem, lang: CvDocument["language"], openEnded: boolean): string {
  const start = formatCvDate(item.startDate, lang);
  const end = formatCvDate(item.endDate, lang);
  if (start && end) return start === end ? start : `${start} – ${end}`;
  if (start) return openEnded ? `${start} – ${lang === "pl" ? "obecnie" : "present"}` : start;
  return end ?? "";
}

/** Splits a contact line written with |, •, ·, ; or commas-between-fields into separate parts. */
export function contactParts(line: string | null | undefined): string[] {
  if (!line?.trim()) return [];
  return line.split(/\s*[|•·;]\s*|\s{2,}/).map((p) => p.trim()).filter(Boolean);
}

/** Sections rendered as compact inline lists instead of bullet lists. */
export const isInlineSection = (s: CvSection) => s.type === "skills" || s.type === "languages";

/** Item rows: bold label (optional) + comma/dot separated values, for skills and languages. */
export function inlineRows(s: CvSection): { label: string | null; value: string }[] {
  const rows: { label: string | null; value: string }[] = [];
  if (s.text?.trim()) rows.push({ label: null, value: s.text.trim() });
  const loose: string[] = [];
  for (const i of s.items) {
    const values = [i.text?.trim(), ...i.bullets.map((b) => b.text.trim())].filter(Boolean).join(" · ");
    if (i.title && values) rows.push({ label: i.title, value: values });
    else if (values || i.title) loose.push(values || i.title!);
  }
  // Items without a label (one skill or language per item) are joined into a single row.
  if (loose.length) rows.push({ label: null, value: loose.join(" · ") });
  return rows;
}

/** Whether items of this section are open-ended (no end date means "present"). */
export const isOpenEnded = (s: CvSection) => s.type === "experience" || s.type === "projects";

/** Second line under an item title: organization · location. */
export const subline = (i: CvItem) => [i.organization, i.location].filter((v) => v && v.trim()).join(" · ");
