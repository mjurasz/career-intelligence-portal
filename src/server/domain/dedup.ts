/**
 * Cross-source deduplication rules.
 *
 * A canonical job is identified by a fingerprint of (normalised company, normalised title, city or
 * "remote"). When fingerprints differ (e.g. "Senior Solution Architect" vs "Solution Architect
 * (Senior)"), a fuzzy rule matches offers of the same company whose titles are very similar and
 * which were seen within a time window.
 */
import { createHash } from "node:crypto";
import type { NormalizedJob } from "./types";
import { diceSimilarity, normalizeCity, normalizeCompany, normalizeTitle } from "./text";

export const DEDUP_SIMILARITY_THRESHOLD = 0.86;
export const DEDUP_WINDOW_DAYS = 60;

export function jobFingerprint(job: Pick<NormalizedJob, "companyName" | "title" | "city" | "workModel">): string {
  const place = job.workModel === "remote" ? "remote" : normalizeCity(job.city);
  const key = [normalizeCompany(job.companyName), normalizeTitle(job.title), place].join("|");
  return createHash("sha1").update(key).digest("hex");
}

export function contentHash(job: Pick<NormalizedJob, "title" | "descriptionText" | "salaryMin" | "salaryMax">): string {
  return createHash("sha256")
    .update([job.title, job.descriptionText.trim(), job.salaryMin ?? "", job.salaryMax ?? ""].join("\u0000"))
    .digest("hex")
    .slice(0, 32);
}

export interface DedupCandidate {
  id: string;
  fingerprint: string;
  title: string;
  companyName: string | null;
  city: string | null;
  workModel: string;
  lastSeenAt: Date;
  availability: string;
}

export type DedupDecision =
  | { kind: "new" }
  | { kind: "duplicate"; jobId: string; reason: "fingerprint" | "similar_title" }
  | { kind: "repost"; jobId: string };

/**
 * Decide whether an incoming normalised job is new, a duplicate of an existing canonical job,
 * or a re-publication of an offer that had expired.
 */
export function decideDedup(incoming: NormalizedJob, candidates: DedupCandidate[], now = new Date()): DedupDecision {
  const fp = jobFingerprint(incoming);
  const company = normalizeCompany(incoming.companyName);
  const title = normalizeTitle(incoming.title);
  const windowMs = DEDUP_WINDOW_DAYS * 24 * 3600 * 1000;

  const match =
    candidates.find((c) => c.fingerprint === fp) ??
    candidates.find((c) => {
      if (!company || normalizeCompany(c.companyName) !== company) return false;
      if (now.getTime() - c.lastSeenAt.getTime() > windowMs && c.availability !== "expired") return false;
      const sameCityOrRemote =
        incoming.workModel === "remote" || c.workModel === "remote" || !incoming.city || !c.city || normalizeCity(incoming.city) === normalizeCity(c.city);
      return sameCityOrRemote && diceSimilarity(title, normalizeTitle(c.title)) >= DEDUP_SIMILARITY_THRESHOLD;
    });

  if (!match) return { kind: "new" };
  if (match.availability === "expired") return { kind: "repost", jobId: match.id };
  return { kind: "duplicate", jobId: match.id, reason: match.fingerprint === fp ? "fingerprint" : "similar_title" };
}

/** Postings not seen in this many consecutive successful syncs are considered expired. */
export const EXPIRY_MISSED_SYNCS = 2;
