/**
 * Deterministic, zero-cost prefilter run before any AI call. It only rejects offers that clearly
 * violate hard user constraints; unknown data always passes (never penalise missing information).
 */
import type { NormalizedJob, SearchPreferences } from "./types";
import { convertCurrency, toMonthly } from "./salary";
import { normalizeCity, stripDiacritics } from "./text";

export interface PrefilterResult {
  pass: boolean;
  reasons: string[];
}

type PrefilterJob = Pick<
  NormalizedJob,
  "title" | "descriptionText" | "workModel" | "city" | "salaryMin" | "salaryMax" | "salaryCurrency" | "salaryPeriod" | "publishedAt"
>;

export function prefilterJob(job: PrefilterJob, prefs: SearchPreferences, now = new Date()): PrefilterResult {
  const reasons: string[] = [];
  const title = stripDiacritics(job.title.toLowerCase());
  const text = stripDiacritics(`${job.title} ${job.descriptionText}`.toLowerCase());

  for (const kw of prefs.excludedKeywords) {
    const k = stripDiacritics(kw.toLowerCase().trim());
    if (k && title.includes(k)) reasons.push(`title contains excluded keyword "${kw}"`);
  }
  if (prefs.requiredKeywords.length) {
    const anyHit = prefs.requiredKeywords.some((kw) => text.includes(stripDiacritics(kw.toLowerCase().trim())));
    if (!anyHit) reasons.push("none of the required keywords present");
  }
  if (job.workModel !== "unknown" && !prefs.workModels.includes(job.workModel)) {
    // An on-site/hybrid role in an accepted city is still acceptable.
    const cityOk = job.city && prefs.locations.some((l) => normalizeCity(l) === normalizeCity(job.city));
    if (!(job.workModel !== "remote" && cityOk)) reasons.push(`work model ${job.workModel} not accepted`);
  }
  if (job.publishedAt && prefs.maxJobAgeDays > 0) {
    const ageDays = (now.getTime() - job.publishedAt.getTime()) / 86_400_000;
    if (ageDays > prefs.maxJobAgeDays) reasons.push(`published ${Math.round(ageDays)} days ago`);
  }
  if (prefs.minSalaryMonthly && (job.salaryMax ?? job.salaryMin) != null) {
    const monthly = convertCurrency(toMonthly(job.salaryMax ?? job.salaryMin, job.salaryPeriod), job.salaryCurrency, prefs.salaryCurrency);
    if (monthly != null && monthly < 0.6 * prefs.minSalaryMonthly) reasons.push("salary far below expectation");
  }
  return { pass: reasons.length === 0, reasons };
}
