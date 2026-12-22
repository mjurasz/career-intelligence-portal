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

/**
 * The signed-in page follows the account's language, so nothing below may be required: the wording only
 * makes the result cleaner. The non-English wordings are best guesses, not copied from real pages.
 */
const DESCRIPTION_HEADING = /^(about the job|(informacje )?o (tej )?ofercie( pracy)?|informacje o pracy|info zum job|über den job)$/i;
/** Modules LinkedIn shows below the description. */
const AFTER_DESCRIPTION = /^(Set alert for similar jobs|About the company|More jobs|Similar jobs|See how you compare|Job search faster with Premium|Interested in working with us|Looking for talent\?|People also viewed|Exclusive Job Seeker Insights|Ustaw alert|Informacje o firmie$|Podobne oferty( pracy)?$|Więcej ofert( pracy)?$)(?![\p{L}])/iu;
/** Header lines that are controls or badges, not the title or company. */
const NOISE = /^(share|save|saved|apply|easy apply|message|follow|show more options|more options|verified( job)?|promoted.*|.*\blogo|company logo.*|back|dismiss|·|\d+ notifications?|udostępnij|zapisz|zapisano|aplikuj.*|łatwe aplikowanie|wiadomość|obserwuj|(pokaż )?więcej( opcji)?|zweryfikowan[aeoy].*|promowan[aeoy].*|logo .*|wstecz|odrzuć|\d+ powiadomie.*)$/iu;
const CONTROL = /^(save|saved|apply|easy apply|zapisz|zapisano|aplikuj.*|łatwe aplikowanie)$/iu;
const EXPAND = /^(…|\.\.\.)?\s*((show |see )?(more|less)|(pokaż |zobacz )?(więcej|mniej))$/iu;
const AGE = /(\d+)\s*(minut|hour|godzin|day|dzień|dni|week|tydzień|tygodni|month|miesiąc|miesięc)/iu;
const AGE_DAYS: Record<string, number> = { minut: 1 / 1440, hour: 1 / 24, godzin: 1 / 24, day: 1, dzień: 1, dni: 1, week: 7, tydzień: 7, tygodni: 7, month: 30, miesiąc: 30, miesięc: 30 };
const JUST_NOW = /\bjust now\b|przed chwilą/i;
/** "place · age · applicants": words where known, otherwise any " · " line with a number in it. */
const isMeta = (l: string) => l.length < 200 && l.includes(" · ") && (/\d/.test(l) || JUST_NOW.test(l) || /\bago\b|\bapplicants?\b|\bclicked apply\b|temu|kandydat/i.test(l));
/** Without a known heading, a line this long is taken as running text of the description. */
const PROSE = 80;

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const cleanTitle = (s: string) => clean(s).replace(/ with verification$/i, "");

function postedAt(text: string, now: Date): Date | null {
  if (JUST_NOW.test(text)) return now;
  const m = text.match(AGE);
  return m && new Date(now.getTime() - Number(m[1]) * AGE_DAYS[m[2].toLowerCase()] * 86400_000);
}

/** Lines of the page; a separator on its own line is joined with its neighbours. */
function pageLines(result: McpResult): string[] {
  const text = (result.sections?.job_posting ?? "").replace(/\s*\n\s*·\s*\n\s*/g, " · ");
  return text.split("\n").map(clean).filter(Boolean);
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
 * title come first (in either order), then "place · age · applicants", buttons, and the description.
 * Without a known description heading, the description starts after the last button (or the place
 * line) above the first long line. Returns null when there is no title or no description.
 */
export function parseAccountJob(id: string, result: McpResult, titleHint?: string, now = new Date()): NormalizedJob | null {
  const lines = pageLines(result);
  const refs = (result.references?.job_posting ?? []).flatMap((r) => (r.text && !NOISE.test(clean(r.text)) ? [{ ...r, text: clean(r.text) }] : []));
  const companies = refs.filter((r) => r.kind === "company").map((r) => r.text);
  const similar = new Set(refs.filter((r) => r.kind === "job" && r.context === "similar job").map((r) => cleanTitle(r.text)));

  const heading = lines.findIndex((l) => DESCRIPTION_HEADING.test(l));
  let bodyAt = heading + 1;
  if (heading < 0) {
    const prose = lines.findIndex((l) => l.length >= PROSE && !isMeta(l));
    if (prose < 0) return null;
    const above = lines.slice(0, prose);
    bodyAt = Math.max(above.findLastIndex((l) => CONTROL.test(l)), above.findIndex(isMeta)) + 1;
    if (!bodyAt) bodyAt = prose;
  }
  const header = lines.slice(0, heading < 0 ? bodyAt : heading);
  const rest = lines.slice(bodyAt);
  const end = rest.findIndex((l) => AFTER_DESCRIPTION.test(l) || similar.has(cleanTitle(l)));
  const description = (end < 0 ? rest : rest.slice(0, end)).filter((l) => !EXPAND.test(l)).join("\n");
  if (description.length < 100) return null;

  const metaAt = header.findIndex(isMeta);
  // Another layout puts "company · place" under the title.
  const pairAt = header.findIndex((l, i) => i !== metaAt && !NOISE.test(l) && (companies.length ? companies.some((c) => l.startsWith(`${c} · `)) : metaAt < 0 && l.split(" · ").length === 2));
  const pair = pairAt < 0 ? null : header[pairAt].split(" · ");
  const isName = (l: string) => !NOISE.test(l) && !l.includes(" · ");
  const names = header.slice(0, pairAt >= 0 ? pairAt : metaAt >= 0 ? metaAt : undefined).filter(isName);
  const company = pair?.[0] ?? companies.find((c) => names.includes(c)) ?? (metaAt >= 0 && names.length > 1 ? names[0] : null);
  const ownLink = refs.find((r) => r.kind === "job" && r.url.includes(`/jobs/view/${id}`) && header.includes(r.text))?.text;
  const candidates = names.filter((l) => l !== company);
  // With a place line the title is right above it; without one it is the first line that is not the company.
  const title = titleHint ?? ownLink ?? (pair || metaAt >= 0 ? candidates.at(-1) : candidates[0]);
  if (!title) return null;

  const meta = metaAt < 0 ? "" : header[metaAt];
  const location = (pair?.[1] ?? meta.split(" · ")[0]).replace(/\s*\([^)]*\)$/, "");
  const locationText = location && !AGE.test(location) && !JUST_NOW.test(location) && !/applicant|kandydat/i.test(location) ? location : null;
  const { city, country } = splitLocation(locationText);
  const stated = inferWorkModel(cleanTitle(title), header.slice(Math.max(metaAt, pairAt, 0)).join(" "));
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
    // The header shows how title, company and place were recognised, without opening the page again.
    raw: { via: "linkedin-mcp-server", header: header.slice(-40), headingFound: heading >= 0 },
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
/** Give up when the first offers all fail: more page views on the account would not help. */
const MAX_UNREADABLE = 3;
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
      let unreadText: string | undefined;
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
          if (stop || Date.now() - started > MAX_MS || (!postings.length && unreadable >= MAX_UNREADABLE)) break;
          const r = await step(`Offer ${id}`, "job_posting", () => mcp.getJob(id));
          if (!r) continue;
          const job = parseAccountJob(id, r, title);
          if (job) postings.push(job);
          else {
            unreadable++;
            unreadText ??= (r.sections?.job_posting ?? "").slice(0, 6000) || `(no text) ${r.section_errors?.job_posting?.error_message ?? ""}`;
          }
        }
      } finally {
        await mcp.close().catch(() => undefined);
      }

      const stopped = stop as { message: string; retryable: boolean } | null;
      if (stopped && (!postings.length || !stopped.retryable)) throw new SourceError(stopped.message, stopped.retryable);
      if (stopped) warnings.unshift(stopped.message);
      if (unreadable) warnings.push(`${unreadable} offers could not be read (LinkedIn may show the page in a different layout)${!postings.length && unreadable >= MAX_UNREADABLE ? "; CIP stopped to spare your account" : ""}`);
      if (!stopped && !found.size && !known) warnings.push("LinkedIn returned no offers for these phrases");
      ctx.log("info", `linkedin_account: ${found.size} new offers found, ${postings.length} read, ${known} already known`, { queries });
      return { postings, complete: false, warnings, unreadText };
    },
  };
}

export const linkedinAccountAdapter = createLinkedinAccountAdapter();
