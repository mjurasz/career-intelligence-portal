/** Helpers to map source-specific fields to the normalised job model. */
import type { NormalizedJob, WorkModel } from "@/server/domain/types";
import { detectLanguage, stripDiacritics } from "@/server/domain/text";

export function inferWorkModel(...texts: (string | null | undefined)[]): WorkModel {
  const t = stripDiacritics(texts.filter(Boolean).join(" ").toLowerCase());
  if (/\b(hybrid|hybrydow\w*)\b/.test(t)) return "hybrid";
  if (/\b(remote|zdaln\w*|fully remote|100% remote|home office)\b/.test(t)) return "remote";
  if (/\b(on-?site|onsite|stacjonarn\w*|in office|w biurze)\b/.test(t)) return "onsite";
  return "unknown";
}

export function inferContractTypes(text: string): string[] {
  const t = stripDiacritics(text.toLowerCase());
  const out = new Set<string>();
  if (/\bb2b\b/.test(t)) out.add("b2b");
  if (/umowa o prac|\buop\b|employment contract|permanent/.test(t)) out.add("uop");
  if (/umowa zlecen|\buz\b|mandate contract/.test(t)) out.add("uz");
  if (/umowa o dzielo|\buod\b|contract for specific work/.test(t)) out.add("uod");
  return [...out];
}

export function splitLocation(location: string | null | undefined): { city: string | null; country: string | null } {
  if (!location) return { city: null, country: null };
  const parts = location.split(/[,;|/]/).map((p) => p.trim()).filter(Boolean);
  return { city: parts[0] ?? null, country: parts.length > 1 ? parts[parts.length - 1] : null };
}

export function baseJob(partial: Partial<NormalizedJob> & Pick<NormalizedJob, "externalId" | "sourceType" | "title">): NormalizedJob {
  const description = partial.descriptionText ?? "";
  return {
    url: null,
    companyName: null,
    companyLogoUrl: null,
    locationText: null,
    city: null,
    country: null,
    workModel: "unknown",
    contractTypes: [],
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    salaryPeriod: null,
    salaryIsEstimate: false,
    publishedAt: null,
    expiresAt: null,
    raw: {},
    ...partial,
    descriptionText: description,
    language: partial.language ?? (description ? detectLanguage(`${partial.title} ${description}`) : null),
  };
}

export function safeDate(v: unknown): Date | null {
  if (v == null || v === "") return null;
  const d = typeof v === "number" ? new Date(v) : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
}
