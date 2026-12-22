/**
 * EXPERIMENTAL – LinkedIn Jobs through JobSpy (https://github.com/speedyapply/JobSpy, MIT), the
 * most used open-source job scraper. JobSpy is a Python library, so this adapter runs
 * scripts/jobspy/linkedin_search.py as a child process (JSON in, JSON out).
 *
 * It reads the job pages LinkedIn shows without signing in: no account, cookies or proxies, so the
 * user's LinkedIn account is not involved. LinkedIn's User Agreement prohibits automated access and
 * its robots.txt disallows it; JobSpy does not check robots.txt and sends a browser User-Agent.
 * Therefore opt-in only, low volume, a pause before each request, and a stop at the first block.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import * as cheerio from "cheerio";
import { z } from "zod";
import type { NormalizedJob } from "@/server/domain/types";
import { env } from "@/server/config/env";
import type { JobSourceAdapter } from "../types";
import { SourceError } from "../types";
import { baseJob, inferContractTypes, inferWorkModel, safeDate, splitLocation } from "../normalize";
import { scrapeMinIntervalMs } from "../scrape";

const Config = z.object({
  queries: z.array(z.string()).default([]),
  /** Adds the phrases derived from the profile: desired roles and active career paths. */
  useDiscoveryQueries: z.boolean().default(true),
  /** Any place LinkedIn understands: a country, region or city. */
  locations: z.array(z.string().min(1)).min(1).max(3).default(["Poland"]),
  /** Search radius around a city, in miles (LinkedIn's unit). */
  distanceMiles: z.number().int().min(0).max(100).nullable().default(null),
  maxDaysOld: z.number().int().min(1).max(30).default(14),
  maxQueries: z.number().int().min(1).max(6).default(4),
  resultsPerQuery: z.number().int().min(1).max(30).default(30),
  /** New offers opened per run; the rest are picked up by the next run. */
  maxDetailsPerRun: z.number().int().min(1).max(50).default(30),
});
type Config = z.infer<typeof Config>;

export interface JobSpyRequest {
  searches: { query: string; location: string; distance: number | null }[];
  hoursOld: number;
  resultsPerSearch: number;
  maxDetails: number;
  knownIds: string[];
  /** Pause before each opened offer. */
  minIntervalSeconds: number;
  /** Pause between result pages, which LinkedIn limits more strictly. */
  searchIntervalSeconds: number;
  /** Pause after a rate limit during the search, before the offers already found are read. */
  rateLimitPauseSeconds: number;
  /** Time budget; the script returns what it has when it is used up. */
  maxSeconds: number;
}

const JobSpyJob = z.object({
  id: z.string().min(1),
  title: z.string(),
  company: z.string().nullish(),
  company_logo: z.string().nullish(),
  location: z.string().nullish(),
  is_remote: z.boolean().nullish(),
  date_posted: z.string().nullish(),
  description: z.string(),
  interval: z.string().nullish(),
  min_amount: z.number().nullish(),
  max_amount: z.number().nullish(),
  currency: z.string().nullish(),
  job_type: z.string().nullish(),
  job_level: z.string().nullish(),
  job_function: z.string().nullish(),
  company_industry: z.string().nullish(),
});
const JobSpyResponse = z.object({
  jobs: z.array(JobSpyJob),
  found: z.number(),
  skippedKnown: z.number(),
  error: z.string().nullable(),
  blocked: z.boolean(),
  warnings: z.array(z.string()),
});
export type JobSpyResponse = z.infer<typeof JobSpyResponse>;

const PERIODS = { hourly: "hour", daily: "day", monthly: "month", yearly: "year" } as const;

/** Plain text with line breaks; JobSpy writes Polish letters as named entities (&oacute;, &lstrok;). */
function descriptionText(html: string): string {
  const marked = html
    .replace(/\s+/g, " ")
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<br\s*\/?>|<\/(p|li|ul|ol|div|h[1-6])>/gi, "\n");
  return cheerio.load(marked).text().split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l && l !== "•").join("\n");
}

export function mapJobSpyJob(j: z.infer<typeof JobSpyJob>): NormalizedJob {
  const description = descriptionText(j.description);
  const { city, country } = splitLocation(j.location);
  const period = PERIODS[j.interval as keyof typeof PERIODS] ?? null;
  const hasSalary = period != null && j.min_amount != null;
  const stated = inferWorkModel(j.title, j.location);
  return baseJob({
    externalId: j.id,
    sourceType: "linkedin",
    url: `https://www.linkedin.com/jobs/view/${j.id}/`,
    title: j.title,
    companyName: j.company || null,
    companyLogoUrl: j.company_logo?.startsWith("https://") ? j.company_logo : null,
    locationText: j.location || null,
    // A single name is a country or a region ("Poland"), not a city.
    city: country ? city : null,
    country: country ?? city,
    workModel: stated !== "unknown" ? stated : j.is_remote ? "remote" : inferWorkModel(description.slice(0, 3000)),
    contractTypes: inferContractTypes(description),
    salaryMin: hasSalary ? j.min_amount : null,
    salaryMax: hasSalary ? (j.max_amount ?? null) : null,
    salaryCurrency: hasSalary ? (j.currency ?? null) : null,
    salaryPeriod: hasSalary ? period : null,
    descriptionText: description,
    publishedAt: safeDate(j.date_posted),
    raw: { via: "jobspy", employmentType: j.job_type, seniority: j.job_level, jobFunction: j.job_function, industry: j.company_industry },
  });
}

const RUN_TIMEOUT_MS = 13 * 60_000; // below the 15 min expiry of the source.sync queue
const MAX_SECONDS = 11 * 60;
// Measured on 22 Dec 2026: a 429 on the 5th result page at 5-6 s, none in 12 pages at 15 s.
const SEARCH_INTERVAL_SECONDS = 15;
const RATE_LIMIT_PAUSE_SECONDS = 90; // LinkedIn's limit usually clears within about a minute

/** Runs the JobSpy script. `script` is replaceable in tests. */
export function runJobSpy(request: JobSpyRequest, python = env().JOBSPY_PYTHON, script = path.join(process.cwd(), "scripts/jobspy/linkedin_search.py")): Promise<JobSpyResponse> {
  return new Promise((resolve, reject) => {
    // The script needs no secrets, so it does not inherit the worker's environment.
    const childEnv: Record<string, string | undefined> = { PATH: process.env.PATH, HOME: process.env.HOME, SYSTEMROOT: process.env.SYSTEMROOT, HTTPS_PROXY: process.env.HTTPS_PROXY, REQUESTS_CA_BUNDLE: process.env.REQUESTS_CA_BUNDLE, PYTHONIOENCODING: "utf-8", PYTHONDONTWRITEBYTECODE: "1" };
    const child = spawn(python, [script], { env: childEnv as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "pipe"], timeout: RUN_TIMEOUT_MS });
    const out: Buffer[] = [];
    let stderr = "";
    child.stdout.on("data", (d: Buffer) => out.push(d));
    child.stderr.on("data", (d: Buffer) => { stderr = (stderr + d.toString("utf8")).slice(-2000); });
    child.stdin.on("error", () => undefined); // the exit handler reports a child that died early
    child.on("error", (err: NodeJS.ErrnoException) => {
      reject(new SourceError(err.code === "ENOENT" ? `Python not found (${python}). LinkedIn needs JobSpy: rebuild the Docker image, or see docs/13-deployment.md § 13.1.` : `JobSpy could not start: ${err.message}`, false));
    });
    child.on("close", (code, signal) => {
      if (signal) return reject(new SourceError("JobSpy took too long and was stopped", true));
      if (code !== 0) {
        if (/No module named/.test(stderr)) return reject(new SourceError("JobSpy is not installed: rebuild the Docker image, or see docs/13-deployment.md § 13.1.", false));
        return reject(new SourceError(`JobSpy failed: ${stderr.trim().split("\n").at(-1) ?? `exit code ${code}`}`, true));
      }
      try {
        resolve(JobSpyResponse.parse(JSON.parse(Buffer.concat(out).toString("utf8"))));
      } catch {
        reject(new SourceError("JobSpy returned an unexpected result", true));
      }
    });
    child.stdin.end(JSON.stringify(request));
  });
}

export function createLinkedinAdapter(run: (r: JobSpyRequest) => Promise<JobSpyResponse> = runJobSpy): JobSourceAdapter<Config, Record<string, never>> {
  return {
    type: "linkedin",
    displayName: "LinkedIn Jobs (experimental, JobSpy)",
    description: "EXPERIMENTAL. Searches LinkedIn for your desired roles and career paths and reads the full text of new offers, which CIP then scores against your profile. Uses the open-source JobSpy library.",
    compliance: "No public API. LinkedIn's User Agreement and robots.txt prohibit automated access – you enable this at your own risk. CIP never signs in and does not use your LinkedIn account; it reads only the pages visible without an account, pauses 15 s between result pages and at least 5 s between offers and stops when LinkedIn blocks it. LinkedIn may temporarily block your IP address.",
    configSchema: Config as never,
    secretsSchema: null,
    defaultIntervalMinutes: 1440,
    scheduled: true,
    usesSearchQueries: true,
    experimental: true,
    slow: true,
    async fetch(ctx) {
      const cfg = ctx.config;
      const queries = [...new Set([...cfg.queries, ...(cfg.useDiscoveryQueries ? ctx.queries : [])].map((q) => q.trim()).filter(Boolean))].slice(0, cfg.maxQueries);
      if (!queries.length) throw new SourceError("No search phrases: set desired roles in Preferences, analyse your profile, or add \"queries\" to this source", false);
      const r = await run({
        searches: queries.flatMap((query) => cfg.locations.map((location) => ({ query, location, distance: cfg.distanceMiles }))),
        hoursOld: cfg.maxDaysOld * 24,
        resultsPerSearch: cfg.resultsPerQuery,
        maxDetails: cfg.maxDetailsPerRun,
        knownIds: [...(ctx.knownExternalIds ?? [])],
        minIntervalSeconds: scrapeMinIntervalMs() / 1000,
        searchIntervalSeconds: SEARCH_INTERVAL_SECONDS,
        rateLimitPauseSeconds: RATE_LIMIT_PAUSE_SECONDS,
        maxSeconds: MAX_SECONDS,
      });
      const problem = r.error && (r.blocked ? `LinkedIn is limiting requests (${r.error}). The search was cut short; try again in a few hours.` : `LinkedIn search failed: ${r.error}`);
      // A rate limit passes on its own, so the source stays enabled.
      if (problem && !r.jobs.length) throw new SourceError(problem, true);
      const warnings = [...(problem ? [problem] : []), ...r.warnings];
      if (!r.found && !r.skippedKnown) warnings.push("LinkedIn returned no offers for these phrases and locations");
      ctx.log("info", `linkedin: ${r.found} new offers found, ${r.jobs.length} read, ${r.skippedKnown} already known`, { queries });
      return { postings: r.jobs.map(mapJobSpyJob), complete: false, warnings };
    },
  };
}

export const linkedinAdapter = createLinkedinAdapter();
