/** Converts AI CV structure output into an id-addressable CvDocument and builds the local header. */
import type { CvDocument } from "@/server/domain/types";
import type { CvStructure } from "@/server/ai/prompts/schemas";

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE = /(?:\+\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{3}/;
const LINKEDIN = /(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[^\s)]+/i;

/** Contact line is built locally from the original document – it never goes through the AI. */
export function extractContactLine(originalText: string): string | null {
  const parts = [originalText.match(EMAIL)?.[0], originalText.match(PHONE)?.[0], originalText.match(LINKEDIN)?.[0]].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

export function guessFullName(originalText: string): string | null {
  const first = originalText.split("\n").map((l) => l.trim()).find((l) => l.length > 3);
  if (!first) return null;
  // Typical CV header: 2-4 capitalised words, no digits/@
  return /^[A-ZĄĆĘŁŃÓŚŹŻ][\p{L}'-]+(\s+[A-ZĄĆĘŁŃÓŚŹŻ][\p{L}'-]+){1,3}$/u.test(first) ? first : null;
}

export function toCvDocument(s: CvStructure, header: { fullName: string; contactLine: string | null }): CvDocument {
  return {
    language: s.language,
    header: { fullName: header.fullName, headline: s.headline, contactLine: header.contactLine },
    sections: s.sections.map((sec, si) => {
      const sid = `s${si + 1}`;
      return {
        id: sid,
        type: sec.type,
        title: sec.title,
        text: sec.text,
        items: sec.items.map((it, ii) => {
          const iid = `${sid}i${ii + 1}`;
          return {
            id: iid,
            title: it.title,
            organization: it.organization,
            location: it.location,
            startDate: it.startDate,
            endDate: it.endDate,
            text: it.text,
            bullets: it.bullets.map((b, bi) => ({ id: `${iid}b${bi + 1}`, text: b.text })),
          };
        }),
      };
    }),
  };
}
