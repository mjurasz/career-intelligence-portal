/**
 * EXPERIMENTAL – LinkedIn Jobs through the user's own LinkedIn account, using linkedin-mcp-server
 * (https://github.com/stickerdaniel/linkedin-mcp-server, Apache-2.0) in its own container.
 *
 * The user signs in once in that container's browser; CIP never sees the password or the session.
 * LinkedIn's User Agreement prohibits automated access and the server's authors warn that accounts
 * using it can be restricted or banned. Hence opt-in, few pages, long pauses, and a stop at the first
 * sign of a limit, a sign-in request or a restriction.
 */
import { z } from "zod";
import type { NormalizedJob } from "@/server/domain/types";
import { env } from "@/server/config/env";
import type { JobSourceAdapter } from "../types";
import { SourceError } from "../types";
import { baseJob, inferContractTypes, inferWorkModel, splitLocation } from "../normalize";
import { connectLinkedinMcp, LinkedinMcpError, type LinkedinMcp, type McpReference, type McpResult } from "../linkedin-mcp-client";

const Config = z.object({
  queries: z.array(z.string()).default([]),
  /** Adds the phrases derived from the profile: desired roles and active career paths. */
  useDiscoveryQueries: z.boolean().default(true),
  location: z.string().default("Poland"),
  datePosted: z.enum(["past_24_hours", "past_week", "past_month"]).default("past_week"),
  maxQueries: z.number().int().min(1).max(5).default(3),
  maxPagesPerQuery: z.number().int().min(1).max(3).default(1),
  /** New offers opened per run; the rest are picked up by the next run. */
  maxDetailsPerRun: z.number().int().min(1).max(25).default(15),
  /** Pause before each search and each opened offer. */
  pauseSeconds: z.number().int().min(10).max(120).default(20),
});
type Config = z.infer<typeof Config>;

const DESCRIPTION_HEADING = /^About the job$/;
/** Modules LinkedIn shows below the description. */
const AFTER_DESCRIPTION = /^(Set alert for similar jobs|About the company|More jobs|Similar jobs|See how you compare|Job search faster with Premium|Interested in working with us|Looking for talent\?|People also viewed|Exclusive Job Seeker Insights)\b/i;
/** Header lines that are controls or badges, not the title or company. */
const NOISE = /^(share|save|saved|apply|easy apply|message|follow|show more options|more options|verified( job)?|promoted.*|.*\blogo|company logo.*|back|dismiss|·|\d+ notifications?)$/i;
const AGE = /\b(?:(\d+)\s*(minute|hour|day|week|month)s?|just now)(?:\s+ago)?\b/i;
const META = /\bago\b|\bjust now\b|\bapplicants?\b|\bclicked apply\b/i;

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const cleanTitle = (s: string) => clean(s).replace(/ with verification$/i, "");

function postedAt(text: string, now: Date): Date | null {
  const m = text.match(AGE);
  if (!m) return null;
  if (!m[1]) return now;
  const days = { minute: 1 / 1440, hour: 1 / 24, day: 1, week: 7, month: 30 }[m[2].toLowerCase()]!;
  return new Date(now.getTime() - Number(m[1]) * days * 86400_000);
}

/** Titles by job id from the links on a result page (LinkedIn's newer page has no such links). */
export function titlesFromSearch(references: McpReference[] = []): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of references) {
    const id = r.kind === "job" ? r.url.match(/\/jobs\/view\/(\d+)/)?.[1] : undefined;
    if (id && r.text && !NOISE.test(r.text)) out.set(id, cleanTitle(r.text));
  }
  return out;
}

/**
 * Reads an offer from the visible text of its page. The server returns text, not fields: company and
 * title come first, then "place · age · applicants", then buttons, then "About the job".
 * Returns null when the title or the description cannot be identified.
 */
export function parseAccountJob(id: string, result: McpResult, titleHint?: string, now = new Date()): NormalizedJob | null {
  const lines = (result.sections?.job_posting ?? "").split("\n").map(clean).filter(Boolean);
  const heading = lines.findIndex((l) => DESCRIPTION_HEADING.test(l));
  if (heading < 0) return null;
  const header = lines.slice(0, heading);
  const rest = lines.slice(heading + 1);
  const end = rest.findIndex((l) => AFTER_DESCRIPTION.test(l));
  const description = (end < 0 ? rest : rest.slice(0, end)).filter((l) => !/^(…|\.\.\.)?\s*(show )?(more|less)$/i.test(l)).join("\n");

  const metaAt = header.findIndex((l) => l.includes(" · ") && META.test(l));
  const names = (metaAt < 0 ? header : header.slice(0, metaAt)).filter((l) => !NOISE.test(l));
  const companies = (result.references?.job_posting ?? []).filter((r) => r.kind === "company" && r.text && !NOISE.test(r.text)).map((r) => clean(r.text!));
  const company = companies.find((c) => names.includes(c)) ?? (metaAt >= 0 && names.length > 1 ? names[0] : null);
  const title = titleHint ?? (metaAt < 0 ? undefined : names.filter((l) => l !== company).at(-1));
  if (!title || description.length < 100) return null;

  const meta = metaAt < 0 ? "" : header[metaAt];
  const location = meta.split(" · ")[0].replace(/\s*\((on-site|hybrid|remote)\)$/i, "");
  const locationText = location && !META.test(location) ? location : null;
  const { city, country } = splitLocation(locationText);
  const stated = inferWorkModel(cleanTitle(title), header.slice(Math.max(metaAt, 0)).join(" "));
  return baseJob({
    externalId: id,
    sourceType: "linkedin",
    url: `https://www.linkedin.com/jobs/view/${id}/`,
    title: cleanTitle(title),
    companyName: company,
    locationText,
    city: country ? city : null,
    country: country ?? city,
    workModel: stated !== "unknown" ? stated : inferWorkModel(description.slice(0, 3000)),
    contractTypes: inferContractTypes(description),
    descriptionText: description,
    publishedAt: postedAt(meta, now),
    raw: { via: "linkedin-mcp-server" },
  });
}

/** Codes after which nothing more is requested in this run. */
const STOP: Record<string, { message: string; retryable: boolean }> = {
  auth_required: { message: "LinkedIn asks you to sign in. Run the sign-in command from docs/13-deployment.md § 13.5, then fetch again.", retryable: true },
  account_restricted: { message: "LinkedIn restricted your account and asks for identity verification. This source is now paused: resolve it on linkedin.com before using it again.", retryable: false },
  rate_limited: { message: "LinkedIn is limiting requests from your account. CIP stopped; wait at least a day before fetching again.", retryable: true },
  network: { message: "linkedin-mcp-server could not reach LinkedIn.", retryable: true },
  browser_busy: { message: "The LinkedIn browser is busy (is the sign-in command still running?).", retryable: true },
  browser_unavailable: { message: "The LinkedIn browser could not start; see \"docker compose logs linkedin\".", retryable: true },
  unreachable: { message: "linkedin-mcp-server stopped responding; see \"docker compose logs linkedin\".", retryable: true },
};
const MAX_MS = 11 * 60_000; // plus one 190 s call stays below the 15 min expiry of the source.sync queue

interface Deps {
  connect: () => Promise<LinkedinMcp>;
  sleep: (ms: number) => Promise<void>;
}

export function createLinkedinAccountAdapter(deps: Partial<Deps> = {}): JobSourceAdapter<Config, Record<string, never>> {
  const connect = deps.connect ?? (() => connectLinkedinMcp(env().LINKEDIN_MCP_URL, env().LINKEDIN_MCP_HTTP_TOKEN));
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  return {
    type: "linkedin_account",
    postingType: "linkedin",
    displayName: "LinkedIn – your account (experimental, linkedin-mcp-server)",
    description: "EXPERIMENTAL. Searches LinkedIn while signed in to your account and reads the full text of new offers. Needs the one-time setup and sign-in from docs/13-deployment.md § 13.5.",
    compliance: "LinkedIn's User Agreement prohibits automated access, and LinkedIn can restrict or permanently ban YOUR ACCOUNT for it – there is no guarantee of safety. CIP only searches and reads offers (it never sends, applies or changes anything), pauses between pages, opens few offers per run and stops at any limit or sign-in request. Your password is typed only into the LinkedIn page in the separate browser, never into CIP.",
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

      const started = Date.now();
      const warnings: string[] = [];
      const postings: NormalizedJob[] = [];
      const found = new Map<string, string | undefined>(); // new job id → title from the results
      let known = 0;
      let unreadable = 0;
      let stop: { message: string; retryable: boolean } | null = null;
      let first = true;
      const pause = async () => {
        if (!first) await sleep(cfg.pauseSeconds * 1000 * (1 + Math.random() * 0.4));
        first = false;
      };
      const mcp = await connect();
      /** Runs one call after a pause; a stop condition ends the run, other failures only skip the item. */
      const step = async (what: string, section: string, fn: () => Promise<McpResult>): Promise<McpResult | null> => {
        await pause();
        try {
          const r = await fn();
          if (/rate.?limit/i.test(r.section_errors?.[section]?.error_type ?? "")) throw new LinkedinMcpError("rate limited", "rate_limited");
          return r;
        } catch (err) {
          if (!(err instanceof LinkedinMcpError)) throw err;
          stop = STOP[err.code] ?? null;
          if (!stop && err.code !== "not_found") warnings.push(`${what}: ${err.message}`);
          return null;
        }
      };

      try {
        let locationInKeywords = false;
        for (const q of queries) {
          if (Date.now() - started > MAX_MS / 2) break; // keep time for reading the offers
          const search = () => step(`Search "${q}"`, "search_results", () => mcp.searchJobs({
            keywords: locationInKeywords ? `${q} in ${cfg.location}` : q,
            location: cfg.location && !locationInKeywords ? cfg.location : undefined,
            datePosted: cfg.datePosted,
            maxPages: cfg.maxPagesPerQuery,
          }));
          let r = await search();
          // LinkedIn's newer search ignores the location filter and reads the place from the phrase.
          if (!stop && cfg.location && !locationInKeywords && /did not keep [^(]*\blocation\b/.test(r?.section_errors?.search_results?.error_message ?? "")) {
            locationInKeywords = true;
            r = await search();
          }
          if (stop) break;
          const titles = titlesFromSearch(r?.references?.search_results);
          for (const id of r?.job_ids ?? []) {
            if (ctx.knownExternalIds?.has(id)) known++;
            else if (!found.has(id)) found.set(id, titles.get(id));
          }
        }
        for (const [id, title] of [...found].slice(0, cfg.maxDetailsPerRun)) {
          if (stop || Date.now() - started > MAX_MS) break;
          const r = await step(`Offer ${id}`, "job_posting", () => mcp.getJob(id));
          if (!r) continue;
          const job = parseAccountJob(id, r, title);
          if (job) postings.push(job);
          else unreadable++;
        }
      } finally {
        await mcp.close().catch(() => undefined);
      }

      const stopped = stop as { message: string; retryable: boolean } | null;
      if (stopped && (!postings.length || !stopped.retryable)) throw new SourceError(stopped.message, stopped.retryable);
      if (stopped) warnings.unshift(stopped.message);
      if (unreadable) warnings.push(`${unreadable} offers could not be read (LinkedIn may show the page in a different layout)`);
      if (!stopped && !found.size && !known) warnings.push("LinkedIn returned no offers for these phrases");
      ctx.log("info", `linkedin_account: ${found.size} new offers found, ${postings.length} read, ${known} already known`, { queries });
      return { postings, complete: false, warnings };
    },
  };
}

export const linkedinAccountAdapter = createLinkedinAccountAdapter();
