/**
 * EXPERIMENTAL – No Fluff Jobs HTML scraper for low-volume personal testing.
 *
 * No Fluff Jobs has no documented public API. Its pages are server-side rendered (Angular SSR);
 * the markup carries stable test hooks (verified on saved pages, Dec 2026):
 *   search: a[nfj-postings-item] with [data-cy="title position on the job offer listing"],
 *           [data-cy="salary ranges …"], [data-cy="location …"], [data-cy="contract type …"],
 *           [data-cy="category name …"]; the company name is the first span.tw-truncate after the location icon row.
 *   offer:  #posting-header, #posting-requirements, #posting-tasks, #posting-description,
 *           #posting-specs, #posting-seniority, [data-cy="JobOffer_CompanyProfile"].
 * Search URLs: https://nofluffjobs.com/pl/?criteria=jobPosition%3D'<phrase>' (seen on the site), or any
 * search URL copied from the browser. Undocumented, may change. Terms likely forbid automated
 * collection; opt-in, honours robots.txt, ≥5 s between requests, stops on CAPTCHA / blocks.
 */
import * as cheerio from "cheerio";
import { z } from "zod";
import type { NormalizedJob } from "@/server/domain/types";
import type { JobSourceAdapter } from "../types";
import { SourceError } from "../types";
import { baseJob, inferContractTypes, inferWorkModel, parseSalaryText } from "../normalize";
import { fetchHtmlPolitely } from "../scrape";

const Config = z.object({
  queries: z.array(z.string()).default([]),
  useDiscoveryQueries: z.boolean().default(true),
  /** Search URLs copied from the browser (with your filters). Only nofluffjobs.com. */
  searchUrls: z.array(z.string().url()).default([]),
  maxQueries: z.number().int().min(1).max(5).default(3),
  fetchDetails: z.boolean().default(true),
  maxDetailsPerRun: z.number().int().min(0).max(30).default(15),
});
type Config = z.infer<typeof Config>;

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const BASE = "https://nofluffjobs.com";

function slugFromUrl(url: string): string | null {
  return url.match(/\/job\/([^/?#]+)/)?.[1]?.toLowerCase() ?? null;
}

/** Parses a No Fluff Jobs listing page into snippet-level postings. */
export function parseNfjSearch(html: string): NormalizedJob[] {
  const $ = cheerio.load(html);
  const out = new Map<string, NormalizedJob>();
  $("a[nfj-postings-item]").each((_, el) => {
    const a = $(el);
    const href = a.attr("href");
    if (!href) return;
    const url = new URL(href, BASE).toString().split("?")[0];
    const id = slugFromUrl(url);
    if (!id) return;
    const title = clean(a.find('[data-cy="title position on the job offer listing"]').text());
    if (!title) return;
    const locEl = a.find('[data-cy="location on the job offer listing"]').first();
    const location = clean(locEl.text());
    const mode = clean(locEl.next("span").text()).replace(/^·\s*/, "");
    const company = clean(locEl.parent().prev("span").find(".tw-truncate").first().text()) || null;
    const salaryText = clean(a.find('[data-cy="salary ranges on the job offer listing"]').text());
    const sal = parseSalaryText(salaryText);
    const contract = clean(a.find('[data-cy="contract type on the job offer listing"]').text());
    const tags = a.find('[data-cy="category name on the job offer listing"]').map((_, t) => clean($(t).text())).get().filter(Boolean);
    const remote = /zdaln|remote/i.test(location);
    out.set(id, baseJob({
      externalId: id,
      sourceType: "nofluffjobs",
      url,
      title,
      companyName: company,
      locationText: [location, mode].filter(Boolean).join(" · ") || null,
      city: remote ? null : location.replace(/\s*\+\d+$/, "") || null,
      country: "PL",
      workModel: remote ? "remote" : inferWorkModel(mode),
      contractTypes: inferContractTypes(contract),
      salaryMin: sal.min,
      salaryMax: sal.max,
      salaryCurrency: sal.currency,
      salaryPeriod: sal.min != null ? sal.period : null,
      descriptionText: tags.length ? `Tagi: ${tags.join(", ")}` : "",
      raw: { snippetOnly: true, tags, salaryText },
    }));
  });
  return [...out.values()];
}

/** Parses a No Fluff Jobs offer page. Returns null when the expected sections are missing. */
export function parseNfjOffer(html: string, url: string): NormalizedJob | null {
  const $ = cheerio.load(html);
  const title = clean($("#posting-header h1").first().text() || $("h1").first().text());
  if (!title || !$("#posting-requirements, #posting-description, #posting-tasks").length) return null;
  const canonical = $('link[rel="canonical"]').attr("href") || url;
  const id = slugFromUrl(canonical) ?? slugFromUrl(url);
  if (!id) return null;
  const section = (sel: string) => {
    const el = $(sel).first().clone();
    el.find("button, script, style").remove();
    el.find("li, p, h2, h3, h4, span.tw-badge, li *").each((_, n) => void $(n).append(" \n"));
    return el
      .text()
      .split("\n")
      .map((l) => clean(l).replace(/^(Oryginalny tekst\.|Original text\.)\s*/i, ""))
      .filter((l) => l && !/^(Pokaż tłumaczenie|Show translation|pokaż wszystko \(\d+\)|show all \(\d+\))$/i.test(l))
      .join("\n");
  };
  const parts = ["#posting-requirements", "#posting-tasks", "#posting-description", "#posting-specs", "#posting-benefits"].map(section).filter(Boolean);
  const salaryText = clean($('[class*="salary"]').first().text());
  const sal = parseSalaryText(salaryText.replace(/oblicz netto/i, ""));
  const seniority = clean($("#posting-seniority").text());
  const specs = clean($("#posting-specs").text());
  const loc = clean($('[data-cy="location_pin"]').text());
  return baseJob({
    externalId: id,
    sourceType: "nofluffjobs",
    url: canonical,
    title,
    companyName: clean($('[data-cy="JobOffer_CompanyProfile"]').first().text()) || null,
    locationText: loc || null,
    country: "PL",
    workModel: /zdaln|remote/i.test(loc) && !/hybryd|hybrid/i.test(loc) ? "remote" : inferWorkModel(loc, specs),
    contractTypes: inferContractTypes(salaryText),
    salaryMin: sal.min,
    salaryMax: sal.max,
    salaryCurrency: sal.currency,
    salaryPeriod: sal.min != null ? sal.period : null,
    descriptionText: parts.join("\n\n"),
    raw: { seniority, salaryText },
  });
}

export function nfjSearchUrl(query: string): string {
  return `${BASE}/pl/?criteria=${encodeURIComponent(`jobPosition='${query.trim().toLowerCase()}'`)}`;
}

export const nofluffjobsAdapter: JobSourceAdapter<Config, Record<string, never>> = {
  type: "nofluffjobs",
  displayName: "No Fluff Jobs (experimental scraper)",
  description: "EXPERIMENTAL. Reads No Fluff Jobs listing pages for your keywords or copied search URLs and, optionally, the full text of new offers. For low-volume personal testing only.",
  compliance: "No public API. No Fluff Jobs terms likely prohibit automated collection – you enable this at your own risk. CIP honours robots.txt, waits at least 5 s between requests, never logs in and stops on any CAPTCHA or block.",
  configSchema: Config as never,
  secretsSchema: null,
  defaultIntervalMinutes: 1440,
  scheduled: true,
  usesSearchQueries: true,
  experimental: true,
  async fetch(ctx) {
    const cfg = ctx.config;
    const ua = ctx.userAgent ?? "CareerIntelligencePortal";
    const urls: string[] = [];
    for (const u of cfg.searchUrls) {
      if (!/(^|\.)nofluffjobs\.com$/i.test(new URL(u).hostname)) throw new SourceError(`Not a No Fluff Jobs URL: ${u}`, false);
      urls.push(u);
    }
    const queries = [...new Set([...cfg.queries, ...(cfg.useDiscoveryQueries ? ctx.queries : [])].map((q) => q.trim()).filter(Boolean))].slice(0, cfg.maxQueries);
    for (const q of queries) urls.push(nfjSearchUrl(q));
    if (!urls.length) throw new SourceError("No search queries or search URLs configured", false);

    const out = new Map<string, NormalizedJob>();
    const warnings: string[] = [];
    for (const url of urls) {
      const jobs = parseNfjSearch(await fetchHtmlPolitely(ctx.http, url, ua));
      if (!jobs.length) warnings.push(`No offers parsed from ${url} (no results, or the page structure changed)`);
      for (const j of jobs) out.set(j.externalId, j);
    }
    if (cfg.fetchDetails && cfg.maxDetailsPerRun > 0) {
      const fresh = [...out.values()].filter((j) => !ctx.knownExternalIds?.has(j.externalId) && j.url).slice(0, cfg.maxDetailsPerRun);
      for (const j of fresh) {
        try {
          const full = parseNfjOffer(await fetchHtmlPolitely(ctx.http, j.url!, ua), j.url!);
          if (full?.descriptionText) out.set(j.externalId, { ...j, ...full, externalId: j.externalId, city: j.city, workModel: full.workModel !== "unknown" ? full.workModel : j.workModel, contractTypes: full.contractTypes.length ? full.contractTypes : j.contractTypes, raw: { ...j.raw, ...full.raw, snippetOnly: false } });
        } catch (err) {
          if (err instanceof SourceError && !err.retryable) throw err;
          warnings.push(`Could not open offer ${j.url}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
    ctx.log("info", `nofluffjobs fetched ${out.size} postings from ${urls.length} pages`);
    return { postings: [...out.values()], complete: false, warnings };
  },
};
