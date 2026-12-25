export function formatSalary(j: { salaryMin: number | null; salaryMax: number | null; salaryCurrency: string | null; salaryPeriod: string | null; salaryIsEstimate?: boolean }, locale = "pl") {
  if (j.salaryMin == null && j.salaryMax == null) return null;
  const nf = new Intl.NumberFormat(locale === "pl" ? "pl-PL" : "en-GB", { maximumFractionDigits: 0 });
  const range = j.salaryMin != null && j.salaryMax != null && j.salaryMin !== j.salaryMax ? `${nf.format(j.salaryMin)}–${nf.format(j.salaryMax)}` : nf.format((j.salaryMax ?? j.salaryMin)!);
  const prefix = j.salaryMin == null ? (locale === "pl" ? "do " : "up to ") : "";
  const period = j.salaryPeriod === "week" ? (locale === "pl" ? "/tydz." : "/wk") : j.salaryPeriod === "year" ? (locale === "pl" ? "/rok" : "/yr") : j.salaryPeriod === "hour" ? "/h" : j.salaryPeriod === "day" ? (locale === "pl" ? "/dzień" : "/day") : locale === "pl" ? "/mies." : "/mo";
  return `${prefix}${range} ${j.salaryCurrency ?? ""}${period}${j.salaryIsEstimate ? " ~" : ""}`.replace("  ", " ");
}

export function formatDate(d: Date | string | null | undefined, locale = "pl") {
  if (!d) return "—";
  return new Date(d).toLocaleDateString(locale === "pl" ? "pl-PL" : "en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatDateTime(d: Date | string | null | undefined, locale = "pl") {
  if (!d) return "—";
  return new Date(d).toLocaleString(locale === "pl" ? "pl-PL" : "en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function scoreColor(score: number | null | undefined) {
  if (score == null) return "text-muted-foreground border-border";
  if (score >= 80) return "text-emerald-600 dark:text-emerald-400 border-emerald-500/40";
  if (score >= 65) return "text-sky-600 dark:text-sky-400 border-sky-500/40";
  if (score >= 50) return "text-amber-600 dark:text-amber-400 border-amber-500/40";
  return "text-rose-600 dark:text-rose-400 border-rose-500/40";
}

export function cn(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}
