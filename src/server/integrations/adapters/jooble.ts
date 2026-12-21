/**
 * Jooble REST API – official job-search API (https://jooble.org/api/about; documentation:
 * jooblehelpcenter.freshdesk.com "REST API documentation").
 *   POST https://{host}/api/{apiKey}  {keywords, location, page, ResultOnPage, radius?}
 * Free plan: 100 requests per day per key, one key per country domain (register on the Polish
 * domain for Polish offers and set `apiHost` to that domain). Responses contain a snippet only;
 * the full ad is behind `link`.
 */
import { z } from "zod";
import { htmlToText } from "@/server/domain/text";
import type { JobSourceAdapter } from "../types";
import { SourceError } from "../types";
import { baseJob, inferContractTypes, inferWorkModel, safeDate, splitLocation } from "../normalize";

const Config = z.object({
  apiHost: z.string().regex(/^([a-z]{2}\.)?jooble\.org$/i, "apiHost must be jooble.org or a country domain such as pl.jooble.org").default("pl.jooble.org"),
  location: z.string().default("Polska"),
  radius: z.enum(["0", "4", "8", "16", "26", "40", "80"]).optional(),
  queries: z.array(z.string()).default([]),
  useDiscoveryQueries: z.boolean().default(true),
  maxQueries: z.number().int().min(1).max(12).default(6),
  resultsOnPage: z.number().int().min(10).max(100).default(50),
  maxPagesPerQuery: z.number().int().min(1).max(3).default(1),
});
const Secrets = z.object({ apiKey: z.string().min(8) });

interface JoobleJob {
  id: number | string;
  title: string;
  location?: string;
  snippet?: string;
  salary?: string;
  source?: string;
  type?: string;
  link?: string;
  company?: string;
  updated?: string;
}

const CURRENCIES: [RegExp, string][] = [[/zł|pln/i, "PLN"], [/€|eur/i, "EUR"], [/\$|usd/i, "USD"], [/£|gbp/i, "GBP"]];

/** Parses Jooble's formatted salary string, e.g. "10 000 - 15 000 zł" or "25 zł/godz.". */
export function parseJoobleSalary(text: string | undefined): { min: number | null; max: number | null; currency: string | null; period: "month" | "year" | "hour" | "day" | null } {
  const none = { min: null, max: null, currency: null, period: null };
  if (!text?.trim()) return none;
  const nums = (text.replace(/(\d)[\s\u00a0.](?=\d{3}\b)/g, "$1").match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => Number(n.replace(",", "."))).filter((n) => n > 0);
  if (!nums.length) return none;
  const currency = CURRENCIES.find(([re]) => re.test(text))?.[1] ?? null;
  const t = text.toLowerCase();
  const period = /godz|hour|\/h\b/.test(t) ? "hour" : /dzien|dzień|dziennie|day/.test(t) ? "day" : /rok|rocz|year|annual/.test(t) ? "year" : "month";
  return { min: Math.min(...nums), max: nums.length > 1 ? Math.max(...nums) : null, currency, period };
}

export const joobleAdapter: JobSourceAdapter<z.infer<typeof Config>, z.infer<typeof Secrets>> = {
  type: "jooble",
  displayName: "Jooble (official API)",
  description: "Aggregated job ads via the official Jooble REST API. Keyword search driven by your preferences and career paths. Free plan: 100 requests/day.",
  compliance: "Official API with a personal key from Jooble's API page. Results link to the original ad; descriptions are snippets.",
  configSchema: Config as never,
  secretsSchema: Secrets,
  defaultIntervalMinutes: 720,
  scheduled: true,
  async fetch(ctx) {
    if (!ctx.secrets?.apiKey) throw new SourceError("Jooble API key not configured (request one on Jooble's API page for your country)", false);
    const cfg = ctx.config;
    const queries = [...new Set([...cfg.queries, ...(cfg.useDiscoveryQueries ? ctx.queries : [])].map((q) => q.trim()).filter(Boolean))].slice(0, cfg.maxQueries);
    if (!queries.length) throw new SourceError("No search queries: add queries in the source config or build your career profile first", false);

    const url = `https://${cfg.apiHost.toLowerCase()}/api/${encodeURIComponent(ctx.secrets.apiKey)}`;
    const out = new Map<string, ReturnType<typeof baseJob>>();
    for (const q of queries) {
      for (let page = 1; page <= cfg.maxPagesPerQuery; page++) {
        const body: Record<string, unknown> = { keywords: q, location: cfg.location, page, ResultOnPage: cfg.resultsOnPage };
        if (cfg.radius) body.radius = cfg.radius;
        const data = await ctx.http.postJson<{ totalCount?: number; jobs?: JoobleJob[] }>(url, body);
        const jobs = data.jobs ?? [];
        for (const j of jobs) {
          const desc = htmlToText(j.snippet ?? "");
          const loc = splitLocation(j.location);
          const sal = parseJoobleSalary(j.salary);
          out.set(String(j.id), baseJob({
            externalId: String(j.id),
            sourceType: "jooble",
            url: j.link ?? null,
            title: htmlToText(j.title),
            companyName: j.company?.trim() || null,
            locationText: j.location ?? null,
            city: loc.city,
            country: "PL",
            workModel: inferWorkModel(j.title, j.type, desc),
            contractTypes: inferContractTypes(`${j.type ?? ""} ${desc}`),
            salaryMin: sal.min,
            salaryMax: sal.max,
            salaryCurrency: sal.currency,
            salaryPeriod: sal.min != null ? sal.period : null,
            salaryIsEstimate: false,
            descriptionText: desc,
            publishedAt: safeDate(j.updated),
            raw: { source: j.source ?? null, snippetOnly: true },
          }));
        }
        if (jobs.length < cfg.resultsOnPage) break;
      }
    }
    ctx.log("info", `jooble fetched ${out.size} postings for ${queries.length} queries`);
    return { postings: [...out.values()], complete: false, warnings: [] };
  },
};
