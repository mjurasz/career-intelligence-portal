/**
 * CV domain: applying change operations to a structured CV and validating them against the
 * truthfulness invariants.
 *
 * Invariants (enforced here, not only in prompts):
 *  1. The original document is never modified – changes are stored separately and applied on read.
 *  2. Job titles, employers and dates of experience items cannot be changed (no op exists for it).
 *  3. Numbers in new text must already exist in the replaced text or in verified profile facts.
 *  4. Technical terms (acronyms, product names) introduced by a change must exist in verified facts.
 *  5. Skills the analysis classified as actual gaps / unconfirmed cannot be introduced.
 *  6. Reorder operations must be permutations of existing ids.
 */
import type { CvBullet, CvChange, CvDocument, CvItem, CvSection } from "./types";
import { stripDiacritics } from "./text";

export function cloneCv(cv: CvDocument): CvDocument {
  return structuredClone(cv);
}

function findSection(cv: CvDocument, sectionId: string | null): CvSection | undefined {
  return cv.sections.find((s) => s.id === sectionId);
}
function findItem(section: CvSection | undefined, itemId: string | null): CvItem | undefined {
  return section?.items.find((i) => i.id === itemId);
}

function reorder<T extends { id: string }>(list: T[], order: string[] | null): T[] {
  if (!order) return list;
  const byId = new Map(list.map((x) => [x.id, x]));
  const out: T[] = [];
  for (const id of order) {
    const x = byId.get(id);
    if (x) {
      out.push(x);
      byId.delete(id);
    }
  }
  return [...out, ...byId.values()];
}

/** Apply accepted changes in order. Unknown targets are ignored (validated earlier). */
export function applyChanges(base: CvDocument, changes: CvChange[], filter: (c: CvChange) => boolean = (c) => c.status === "accepted"): CvDocument {
  const cv = cloneCv(base);
  for (const c of changes.filter(filter)) {
    const section = findSection(cv, c.sectionId);
    const item = findItem(section, c.itemId);
    switch (c.op) {
      case "replace_headline":
        cv.header.headline = c.after ?? cv.header.headline;
        break;
      case "replace_section_text":
        if (section) {
          if (item) item.text = c.after;
          else section.text = c.after;
        }
        break;
      case "replace_bullet": {
        const b = item?.bullets.find((x) => x.id === c.bulletId);
        if (b && c.after) b.text = c.after;
        break;
      }
      case "add_bullet":
        if (item && c.after) item.bullets.push({ id: c.bulletId ?? `${c.id}-b`, text: c.after });
        break;
      case "remove_bullet":
        if (item) item.bullets = item.bullets.filter((b) => b.id !== c.bulletId);
        break;
      case "reorder_bullets":
        if (item) item.bullets = reorder<CvBullet>(item.bullets, c.order);
        break;
      case "reorder_items":
        if (section) section.items = reorder<CvItem>(section.items, c.order);
        break;
      case "reorder_sections":
        cv.sections = reorder<CvSection>(cv.sections, c.order);
        break;
    }
  }
  return cv;
}

/** Plain-text rendering used for exports, AI context and number/term verification. */
export function cvToPlainText(cv: CvDocument): string {
  const lines: string[] = [cv.header.fullName];
  if (cv.header.headline) lines.push(cv.header.headline);
  for (const s of cv.sections) {
    lines.push("", s.title.toUpperCase());
    if (s.text) lines.push(s.text);
    for (const i of s.items) {
      const head = [i.title, i.organization, i.location].filter(Boolean).join(" · ");
      const dates = [i.startDate, i.endDate ?? (i.startDate ? "present" : null)].filter(Boolean).join(" – ");
      if (head || dates) lines.push([head, dates].filter(Boolean).join(" | "));
      if (i.text) lines.push(i.text);
      for (const b of i.bullets) lines.push(`• ${b.text}`);
    }
  }
  return lines.join("\n");
}

export function cvToMarkdown(cv: CvDocument): string {
  const out: string[] = [`# ${cv.header.fullName}`];
  if (cv.header.headline) out.push(`**${cv.header.headline}**`);
  if (cv.header.contactLine) out.push(cv.header.contactLine);
  for (const s of cv.sections) {
    out.push("", `## ${s.title}`);
    if (s.text) out.push("", s.text);
    for (const i of s.items) {
      const head = [i.title, i.organization].filter(Boolean).join(" — ");
      const dates = [i.startDate, i.endDate ?? (i.startDate ? (cv.language === "pl" ? "obecnie" : "present") : null)].filter(Boolean).join(" – ");
      if (head) out.push("", `### ${head}`);
      const meta = [dates, i.location].filter(Boolean).join(" · ");
      if (meta) out.push(`*${meta}*`);
      if (i.text) out.push("", i.text);
      if (i.bullets.length) out.push("", ...i.bullets.map((b) => `- ${b.text}`));
    }
  }
  return out.join("\n") + "\n";
}

// ---------------------------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------------------------
export interface FactCorpus {
  /** Lower-cased text of everything verified: original CV text, confirmed/document skills, profile entries. */
  text: string;
  /** Normalised names of competences that must NOT be introduced (actual gaps, unconfirmed, rejected). */
  forbiddenSkills: string[];
}

const NUMBER_RE = /\d+(?:[.,]\d+)?\s?%?/g;

export function extractNumbers(text: string): string[] {
  return (text.match(NUMBER_RE) ?? []).map((n) => n.replace(/\s/g, "").replace(",", "."));
}

/** Tokens that look like technical terms: acronyms (AWS), CamelCase (TypeScript), or with symbols (C#, Node.js, S/4HANA). */
export function extractTechTerms(text: string): string[] {
  const tokens = text.match(/[A-Za-z][A-Za-z0-9+#./-]*[A-Za-z0-9+#]/g) ?? [];
  return [
    ...new Set(
      tokens.filter((t) => {
        if (/^[A-Z]{2,}[0-9]*s?$/.test(t)) return true; // AWS, SAP, APIs, ISO27001
        if (/[a-z][A-Z]/.test(t)) return true; // TypeScript, SuccessFactors
        if (/[#+]/.test(t)) return true; // C#, C++
        if (/[a-z]\.[a-z]/i.test(t) && !/\.$/.test(t)) return true; // Node.js, ASP.NET
        if (/\//.test(t) && /[A-Z]/.test(t)) return true; // S/4HANA
        return false;
      }),
    ),
  ];
}

const norm = (s: string) => stripDiacritics(s.toLowerCase());

export interface ValidationResult {
  ok: boolean;
  reason?: string;
}

export function validateChange(base: CvDocument, change: CvChange, facts: FactCorpus): ValidationResult {
  const section = findSection(base, change.sectionId);
  const item = findItem(section, change.itemId);

  // Target existence & structural rules
  switch (change.op) {
    case "replace_headline":
      break;
    case "replace_section_text":
      if (!section) return { ok: false, reason: "unknown section" };
      if (change.itemId && !item) return { ok: false, reason: "unknown item" };
      break;
    case "replace_bullet":
    case "remove_bullet":
      if (!item?.bullets.some((b) => b.id === change.bulletId)) return { ok: false, reason: "unknown bullet" };
      break;
    case "add_bullet":
      if (!item) return { ok: false, reason: "unknown item" };
      break;
    case "reorder_bullets":
      if (!item) return { ok: false, reason: "unknown item" };
      if (!isPermutation(item.bullets.map((b) => b.id), change.order)) return { ok: false, reason: "order is not a permutation of bullets" };
      break;
    case "reorder_items":
      if (!section) return { ok: false, reason: "unknown section" };
      if (!isPermutation(section.items.map((i) => i.id), change.order)) return { ok: false, reason: "order is not a permutation of items" };
      break;
    case "reorder_sections":
      if (!isPermutation(base.sections.map((s) => s.id), change.order)) return { ok: false, reason: "order is not a permutation of sections" };
      break;
  }

  const after = change.after ?? "";
  if (!after || change.op.startsWith("reorder") || change.op === "remove_bullet") return { ok: true };

  const before = change.before ?? "";
  const corpus = norm(facts.text) + "\n" + norm(before);

  // Invariant 3 – no invented numbers
  for (const n of extractNumbers(after)) {
    const bare = n.replace("%", "");
    if (!corpus.includes(bare)) return { ok: false, reason: `introduces unverified number "${n}"` };
  }
  // Invariant 4 – no unverified technical terms
  for (const term of extractTechTerms(after)) {
    if (!corpus.includes(norm(term))) return { ok: false, reason: `introduces unverified term "${term}"` };
  }
  // Invariant 5 – no forbidden skills
  const afterNorm = norm(after);
  for (const skill of facts.forbiddenSkills) {
    const s = norm(skill).trim();
    if (s.length < 2) continue;
    const re = new RegExp(`(^|[^a-z0-9])${escapeRegExp(s)}([^a-z0-9]|$)`);
    if (re.test(afterNorm) && !re.test(norm(before))) return { ok: false, reason: `introduces unconfirmed competence "${skill}"` };
  }
  return { ok: true };
}

function isPermutation(ids: string[], order: string[] | null): boolean {
  if (!order || order.length !== ids.length) return false;
  const a = [...ids].sort().join("\u0000");
  const b = [...order].sort().join("\u0000");
  return a === b;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Experience items' immutable fields must be identical between two documents. */
export function immutableFieldsPreserved(a: CvDocument, b: CvDocument): boolean {
  const key = (cv: CvDocument) =>
    cv.sections
      .filter((s) => s.type === "experience")
      .flatMap((s) => s.items.map((i) => `${i.id}|${i.title}|${i.organization}|${i.startDate}|${i.endDate}`))
      .sort()
      .join("\n");
  return key(a) === key(b);
}
