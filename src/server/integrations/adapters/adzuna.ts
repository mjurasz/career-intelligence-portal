/**
 * Adzuna Jobs API – official, documented public API (https://developer.adzuna.com).
 * Supports Poland (country code "pl"). Requires a free app_id/app_key.
 * Limitation: `description` is a snippet; the full ad is behind `redirect_url`. Analyses based on
 * snippets get lower confidence; the user can paste the full text from the job page.
 */
import { z } from "zod";
import { env } from "@/server/config/env";
import { htmlToText } from "@/server/domain/text";
import type { JobSourceAdapter } from "../types";
import { SourceError } from "../types";
import { baseJob, inferContractTypes, inferWorkModel, safeDate, splitLocation } from "../normalize";

const Config = z.object({
  country: z.string().length(2).default("pl"),
  queries: z.array(z.string()).default([]),
  useDiscoveryQueries: z.boolean().default(true),
  where: z.string().optional(),
  maxDaysOld: z.number().int().min(1).max(60).default(7),
  resultsPerPage: z.number().int().min(10).max(50).default(50),
  maxPagesPerQuery: z.number().int().min(1).max(5).default(2),
});
const Secrets = z.object({ appId: z.string().min(1), appKey: z.string().min(1) });

interface AdzunaResult {
  id: string;
  title: string;
  description?: string;
  created?: string;
  redirect_url?: string;
  salary_min?: number;
  salary_max?: number;
  salary_is_predicted?: string | number;
  contract_type?: string;
  contract_time?: string;
  location?: { display_name?: string; area?: string[] };
  company?: { display_name?: string };
  category?: { label?: string; tag?: string };
}

const CURRENCY: Record<string, string> = { pl: "PLN", gb: "GBP", de: "EUR", fr: "EUR", nl: "EUR", at: "EUR", it: "EUR", us: "USD" };

export const adzunaAdapter: JobSourceAdapter<z.infer<typeof Config>, z.infer<typeof Secrets>> = {
  type: "adzuna",
  displayName: "Adzuna (official API)",
  description: "Aggregated job ads for Poland and 15 other countries via the official Adzuna REST API. Keyword search driven by your career paths.",
  compliance: "Official public API with registered app credentials (developer.adzuna.com). Results include a link to the original ad.",
  configSchema: Config as never,
  secretsSchema: Secrets,
  defaultIntervalMinutes: 360,
  scheduled: true,
  usesSearchQueries: true,
  async fetch(ctx) {
    const secrets = ctx.secrets ?? (env().ADZUNA_APP_ID && env().ADZUNA_APP_KEY ? { appId: env().ADZUNA_APP_ID!, appKey: env().ADZUNA_APP_KEY! } : null);
    if (!secrets) throw new SourceError("Adzuna app_id/app_key not configured (register free at developer.adzuna.com)", false);
    const cfg = ctx.config;
    const queries = [...new Set([...cfg.queries, ...(cfg.useDiscoveryQueries ? ctx.queries : [])].map((q) => q.trim()).filter(Boolean))].slice(0, 12);
    if (!queries.length) throw new SourceError("No search queries: add queries in the source config or build your career profile first", false);

    const out = new Map<string, ReturnType<typeof baseJob>>();
    const warnings: string[] = [];
    for (const q of queries) {
      for (let page = 1; page <= cfg.maxPagesPerQuery; page++) {
        const params = new URLSearchParams({
          app_id: secrets.appId,
          app_key: secrets.appKey,
          what: q,
          results_per_page: String(cfg.resultsPerPage),
          max_days_old: String(cfg.maxDaysOld),
          "content-type": "application/json",
        });
        if (cfg.where) params.set("where", cfg.where);
        const url = `https://api.adzuna.com/v1/api/jobs/${cfg.country.toLowerCase()}/search/${page}?${params}`;
        const data = await ctx.http.getJson<{ results?: AdzunaResult[]; count?: number }>(url);
        const results = data.results ?? [];
        for (const r of results) {
          const desc = htmlToText(r.description ?? "");
          const loc = splitLocation(r.location?.display_name);
          out.set(String(r.id), baseJob({
            externalId: String(r.id),
            sourceType: "adzuna",
            url: r.redirect_url ?? null,
            title: htmlToText(r.title),
            companyName: r.company?.display_name ?? null,
            locationText: r.location?.display_name ?? null,
            city: loc.city,
            country: cfg.country.toUpperCase(),
            workModel: inferWorkModel(r.title, desc),
            contractTypes: inferContractTypes(`${r.contract_type ?? ""} ${desc}`),
            salaryMin: r.salary_min ?? null,
            salaryMax: r.salary_max ?? null,
            salaryCurrency: r.salary_min || r.salary_max ? CURRENCY[cfg.country.toLowerCase()] ?? null : null,
            salaryPeriod: r.salary_min || r.salary_max ? "year" : null,
            salaryIsEstimate: String(r.salary_is_predicted ?? "0") === "1",
            descriptionText: desc,
            publishedAt: safeDate(r.created),
            raw: { category: r.category?.label ?? null, snippetOnly: true },
          }));
        }
        if (results.length < cfg.resultsPerPage) break;
      }
    }
    ctx.log("info", `adzuna fetched ${out.size} postings for ${queries.length} queries`);
    return { postings: [...out.values()], complete: false, warnings };
  },
};
