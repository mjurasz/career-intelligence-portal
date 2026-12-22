/**
 * EXPERIMENTAL – Pracuj.pl HTML scraper for low-volume personal testing.
 *
 * Pracuj.pl has no public job-search API. Its pages are server-rendered by Next.js and embed the
 * listing/offer data as JSON in <script id="__NEXT_DATA__"> (verified on saved pages, Dec 2026):
 *   search: props.pageProps.dehydratedState.queries[queryKey[0] = "jobOffers" | "positionedJobOffers"]
 *           .state.data.groupedOffers[] (jobTitle, companyName, offers[].offerAbsoluteUri, ...)
 *   offer:  ...queries[queryKey[0] = "jobOffer"].state.data (attributes, textSections, publicationDetails)
 * The structure is undocumented and may change without notice. Terms of service likely forbid
 * automated collection; the adapter is opt-in, honours robots.txt, waits ≥5 s between requests,
 * and stops on any CAPTCHA / browser check (see ../scrape.ts).
 */
import { z } from "zod";
import { htmlToText } from "@/server/domain/text";
import { FULL_TEXT_MIN_CHARS, type NormalizedJob } from "@/server/domain/types";
import type { JobSourceAdapter } from "../types";
import { SourceError } from "../types";
import { baseJob, inferContractTypes, inferWorkModel, parseSalaryText, safeDate } from "../normalize";
import { extractScriptJson, fetchHtmlPolitely } from "../scrape";

const Config = z.object({
  /** it.pracuj.pl (IT offers only) or www.pracuj.pl (all offers). */
  site: z.enum(["it.pracuj.pl", "www.pracuj.pl"]).default("it.pracuj.pl"),
  /** City as used in Pracuj.pl URLs, e.g. "warszawa". Empty = whole Poland. */
  location: z.string().default(""),
  radiusKm: z.enum(["0", "10", "20", "30", "50", "100"]).default("30"),
  queries: z.array(z.string()).default([]),
  useDiscoveryQueries: z.boolean().default(true),
  /** Search URLs copied from the browser (alternative to queries). Only pracuj.pl hosts. */
  searchUrls: z.array(z.string().url()).default([]),
  maxQueries: z.number().int().min(1).max(5).default(3),
  maxPagesPerQuery: z.number().int().min(1).max(3).default(1),
  /** Open each NEW offer page to get the full description (one extra request per new offer). */
  fetchDetails: z.boolean().default(true),
  maxDetailsPerRun: z.number().int().min(0).max(30).default(15),
});
type Config = z.infer<typeof Config>;

type Json = Record<string, any>;

/** The part of a Pracuj.pl page CIP reads, keyed by query name. Also sent by the browser import. */
export interface PracujPageData {
  jobOffers?: Json | null;
  positionedJobOffers?: Json | null;
  jobOffer?: Json | null;
}

function pageData(html: string): PracujPageData {
  const next = extractScriptJson<Json>(html, "__NEXT_DATA__");
  const queries: Json[] = next?.props?.pageProps?.dehydratedState?.queries ?? [];
  const get = (key: string) => queries.find((q) => Array.isArray(q.queryKey) && q.queryKey[0] === key)?.state?.data ?? null;
  return { jobOffers: get("jobOffers"), positionedJobOffers: get("positionedJobOffers"), jobOffer: get("jobOffer") };
}

function workModelFrom(modes: string[] | undefined, remoteAllowed?: boolean) {
  const t = (modes ?? []).join(" ").toLowerCase();
  if (/hybryd|hybrid/.test(t)) return "hybrid" as const;
  if (/zdaln|home.office|remote/.test(t) || remoteAllowed) return "remote" as const;
  if (/stacjonar|full.office|office/.test(t)) return "onsite" as const;
  return inferWorkModel(t);
}

/** Parses a Pracuj.pl search results page into snippet-level postings. */
export function parsePracujSearch(html: string): NormalizedJob[] {
  return searchPostings(pageData(html));
}

export function searchPostings(data: PracujPageData): NormalizedJob[] {
  const groups: Json[] = [...(data.positionedJobOffers?.groupedOffers ?? []), ...(data.jobOffers?.groupedOffers ?? [])];
  const out = new Map<string, NormalizedJob>();
  for (const g of groups) {
    for (const o of (g.offers ?? []) as Json[]) {
      if (!o.partitionId || !o.offerAbsoluteUri) continue;
      const sal = parseSalaryText(g.salaryDisplayText);
      const technologies = ((g.technologies ?? []) as string[]).join(", ");
      const desc = [g.aiSummary, g.aboutProjectShortDescription, g.jobDescription, technologies && `Technologie: ${technologies}`]
        .filter(Boolean)
        .map((part) => htmlToText(String(part)))
        .join("\n\n")
        .slice(0, FULL_TEXT_MIN_CHARS - 1); // a summary must never pass for the full ad text
      out.set(String(o.partitionId), baseJob({
        externalId: String(o.partitionId),
        sourceType: "pracuj",
        url: String(o.offerAbsoluteUri),
        title: htmlToText(String(g.jobTitle ?? "")),
        companyName: g.companyName ?? null,
        companyLogoUrl: g.companyLogoUri ?? null,
        locationText: o.displayWorkplace ?? null,
        city: o.isWholePoland ? null : o.displayWorkplace ?? null,
        country: "PL",
        workModel: workModelFrom(g.workModes, g.isRemoteWorkAllowed),
        contractTypes: inferContractTypes((g.typesOfContract ?? []).join(" ")),
        salaryMin: sal.min,
        salaryMax: sal.max,
        salaryCurrency: sal.currency,
        salaryPeriod: sal.min != null ? sal.period : null,
        descriptionText: desc,
        publishedAt: safeDate(g.lastPublicated),
        expiresAt: safeDate(g.expirationDate),
        raw: { snippetOnly: true, technologies: g.technologies ?? [], positionLevels: g.positionLevels ?? [] },
      }));
    }
  }
  return [...out.values()];
}

/** Parses a Pracuj.pl offer page (full description). Returns null if the page has no offer data. */
export function parsePracujOffer(html: string, url: string): NormalizedJob | null {
  return offerPosting(pageData(html), url);
}

export function offerPosting(data: PracujPageData, url: string): NormalizedJob | null {
  const o = data.jobOffer;
  if (!o?.attributes) return null;
  const a = o.attributes as Json;
  const emp = (a.employment ?? {}) as Json;
  const contracts = (emp.typesOfContracts ?? []) as Json[];
  const salaried = contracts.find((c) => c.salary)?.salary as Json | undefined;
  const unit = String(salaried?.timeUnit?.longForm?.name ?? "").toLowerCase();
  const sections = ((o.textSections ?? []) as Json[])
    .map((s) => {
      const items: string[] = ((s.textElements ?? []) as string[]).map((t) => t.trim()).filter(Boolean);
      const head = String(s.plainText ?? "").split(",")[0];
      return items.length ? `${head}\n${items.map((t) => `- ${t}`).join("\n")}` : "";
    })
    .filter(Boolean);
  const wp = ((a.workplaces ?? []) as Json[])[0];
  const id = String(o.jobOfferWebId ?? url.match(/oferta,(\d+)/)?.[1] ?? "");
  if (!id) return null;
  return baseJob({
    externalId: id,
    sourceType: "pracuj",
    url: a.offerAbsoluteUrl ?? url,
    title: htmlToText(String(a.jobTitle ?? "")),
    companyName: a.displayEmployerName ?? null,
    locationText: wp?.displayAddress ?? null,
    city: wp?.inlandLocation?.location?.name ?? null,
    country: wp?.isAbroad ? wp?.country?.name ?? null : "PL",
    workModel: workModelFrom((emp.workModes ?? []).map((m: Json) => m.code ?? m.name), emp.entirelyRemoteWork),
    contractTypes: inferContractTypes(contracts.map((c) => c.name).join(" ")),
    salaryMin: salaried?.from ?? null,
    salaryMax: salaried?.to ?? null,
    salaryCurrency: salaried?.currency?.code ?? null,
    salaryPeriod: salaried ? (/hour|godz/.test(unit) ? "hour" : /year|rok|rocz/.test(unit) ? "year" : /day|dzie/.test(unit) ? "day" : "month") : null,
    descriptionText: sections.join("\n\n"),
    publishedAt: safeDate(o.publicationDetails?.lastPublishedUtc),
    expiresAt: safeDate(o.publicationDetails?.expirationDateUtc),
    language: o.jobOfferLanguage?.isoCode ?? null,
    raw: { snippetOnly: false, positionLevels: (emp.positionLevels ?? []).map((p: Json) => p.name), salaryKind: salaried?.salaryKind?.code ?? null },
  });
}

export const isPracujUrl = (url: string) => /^https:$/.test(new URL(url).protocol) && /(^|\.)pracuj\.pl$/i.test(new URL(url).hostname);

/** Postings from page data captured in the user's own browser (see src/lib/pracuj-bookmarklet.ts). */
export function parsePracujPageData(url: string, data: PracujPageData): NormalizedJob[] {
  if (!isPracujUrl(url)) throw new SourceError("Not a Pracuj.pl URL", false);
  const offer = offerPosting(data, url);
  const jobs = (offer?.descriptionText ? [offer] : searchPostings(data)).map((j) => ({ ...j, url: j.url && isPracujUrl(j.url) ? j.url : null }));
  if (!jobs.length) throw new SourceError("No offers found on this Pracuj.pl page", false);
  return jobs;
}

/** Search pages to open in the browser: from the saved Pracuj.pl source, else from the given roles. */
export function pracujSearchLinks(config: unknown, roles: string[]): { label: string; url: string }[] {
  const cfg = Config.safeParse(config ?? {}).data ?? Config.parse({});
  const queries = [...new Set([...cfg.queries, ...(cfg.useDiscoveryQueries || !cfg.queries.length ? roles : [])].map((q) => q.trim()).filter(Boolean))];
  return [
    ...cfg.searchUrls.filter(isPracujUrl).map((url) => ({ label: decodeURIComponent(new URL(url).pathname.split("/")[2]?.split(";")[0] || new URL(url).hostname), url })),
    ...queries.map((q) => ({ label: q, url: pracujSearchUrl(cfg, q, 1) })),
  ].slice(0, 12);
}

const slug = (s: string) => encodeURIComponent(s.trim().toLowerCase());

export function pracujSearchUrl(cfg: Pick<Config, "site" | "location" | "radiusKm">, query: string, page: number): string {
  const loc = cfg.location.trim() ? `/${slug(cfg.location)};wp` : "";
  const params = new URLSearchParams();
  if (loc) params.set("rd", cfg.radiusKm);
  if (page > 1) params.set("pn", String(page));
  const qs = params.toString();
  return `https://${cfg.site}/praca/${slug(query)};kw${loc}${qs ? `?${qs}` : ""}`;
}

export const pracujAdapter: JobSourceAdapter<Config, Record<string, never>> = {
  type: "pracuj",
  displayName: "Pracuj.pl (experimental scraper)",
  description: "EXPERIMENTAL. Reads Pracuj.pl search result pages for your keywords and, optionally, the full text of new offers. For low-volume personal testing only.",
  compliance: "No public API. Pracuj.pl terms likely prohibit automated collection – you enable this at your own risk. CIP honours robots.txt, waits at least 5 s between requests, never logs in and stops on any CAPTCHA or block.",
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
      if (!/(^|\.)pracuj\.pl$/i.test(new URL(u).hostname)) throw new SourceError(`Not a Pracuj.pl URL: ${u}`, false);
      urls.push(u);
    }
    const queries = [...new Set([...cfg.queries, ...(cfg.useDiscoveryQueries ? ctx.queries : [])].map((q) => q.trim()).filter(Boolean))].slice(0, cfg.maxQueries);
    for (const q of queries) for (let p = 1; p <= cfg.maxPagesPerQuery; p++) urls.push(pracujSearchUrl(cfg, q, p));
    if (!urls.length) throw new SourceError("No search queries or search URLs configured", false);

    const out = new Map<string, NormalizedJob>();
    const warnings: string[] = [];
    for (const url of urls) {
      const jobs = parsePracujSearch(await fetchHtmlPolitely(ctx.http, url, ua));
      if (!jobs.length) warnings.push(`No offers parsed from ${url} (no results, or the page structure changed)`);
      for (const j of jobs) out.set(j.externalId, j);
    }

    if (cfg.fetchDetails && cfg.maxDetailsPerRun > 0) {
      const fresh = [...out.values()].filter((j) => !ctx.knownExternalIds?.has(j.externalId) && j.url).slice(0, cfg.maxDetailsPerRun);
      for (const j of fresh) {
        try {
          const full = parsePracujOffer(await fetchHtmlPolitely(ctx.http, j.url!, ua), j.url!);
          if (full?.descriptionText) out.set(j.externalId, { ...full, externalId: j.externalId, companyLogoUrl: j.companyLogoUrl, raw: { ...j.raw, ...full.raw, snippetOnly: false } });
        } catch (err) {
          if (err instanceof SourceError && !err.retryable) throw err; // block / robots: stop the whole run
          warnings.push(`Could not open offer ${j.url}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
    ctx.log("info", `pracuj fetched ${out.size} postings from ${urls.length} pages`);
    return { postings: [...out.values()], complete: false, warnings };
  },
};
