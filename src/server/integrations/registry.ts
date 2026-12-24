/** Adapter registry – add a new source by implementing JobSourceAdapter and listing it here. */
import type { JobSourceAdapter } from "./types";
import { theJobsApiAccount, theJobsApiSample } from "./adapters/thejobsapi";
import { adzunaAdapter } from "./adapters/adzuna";
import { joobleAdapter } from "./adapters/jooble";
import { greenhouseAdapter } from "./adapters/greenhouse";
import { leverAdapter } from "./adapters/lever";
import { rssAdapter } from "./adapters/rss";
import { imapAlertsAdapter } from "./adapters/imap-alerts";
import { pracujAdapter } from "./adapters/pracuj";
import { nofluffjobsAdapter } from "./adapters/nofluffjobs";
import { linkedinAdapter } from "./adapters/linkedin";
import { linkedinAccountAdapter } from "./adapters/linkedin-account";

export const ADAPTERS: Record<string, JobSourceAdapter<any, any>> = {
  [joobleAdapter.type]: joobleAdapter,
  [theJobsApiSample.type]: theJobsApiSample,
  [theJobsApiAccount.type]: theJobsApiAccount,
  [adzunaAdapter.type]: adzunaAdapter,
  [greenhouseAdapter.type]: greenhouseAdapter,
  [leverAdapter.type]: leverAdapter,
  [rssAdapter.type]: rssAdapter,
  [imapAlertsAdapter.type]: imapAlertsAdapter,
  // Experimental, opt-in HTML scrapers (personal testing; see docs/05-job-sources.md)
  [pracujAdapter.type]: pracujAdapter,
  [nofluffjobsAdapter.type]: nofluffjobsAdapter,
  [linkedinAdapter.type]: linkedinAdapter,
  [linkedinAccountAdapter.type]: linkedinAccountAdapter,
};

export function getAdapter(type: string): JobSourceAdapter<any, any> {
  const a = ADAPTERS[type];
  if (!a) throw new Error(`Unknown source type: ${type}`);
  return a;
}

/**
 * Status of the portals named in the requirements, verified 2026-12 (see docs/05-job-sources.md).
 * Shown on the Job Sources page so the user knows what is and is not possible.
 */
export const PORTAL_STATUS = [
  { portal: "Pracuj.pl", officialApi: false, method: "Browser import (bookmark button) + e-mail alerts; experimental opt-in scraper", note: "No public job-search API. The browser import reads the page you have open. The experimental scraper reads page data for personal testing; terms likely prohibit it. Stops on CAPTCHA/blocks." },
  { portal: "No Fluff Jobs", officialApi: false, method: "E-mail alerts + URL/text import; experimental opt-in scraper", note: "No documented public API or RSS. The experimental scraper reads listing pages for personal testing; terms likely prohibit it. Stops on CAPTCHA/blocks." },
  { portal: "Bulldogjob", officialApi: false, method: "E-mail alerts + manual URL/text import", note: "No documented public API; RSS not confirmed. RSS adapter can be used if a feed is offered." },
  { portal: "LinkedIn Jobs", officialApi: false, method: "LinkedIn job-alert e-mails (IMAP / .eml) + manual text paste; experimental opt-in search without an account (JobSpy) or with yours (linkedin-mcp-server)", note: "Job APIs are partner-only (Talent Solutions). The User Agreement prohibits automated access. JobSpy reads only pages visible without an account; linkedin-mcp-server uses your account, which LinkedIn can restrict or ban." },
  { portal: "Jooble", officialApi: true, method: "Official REST API (free plan: 100 requests/day per key)", note: "Aggregator with a Polish domain; one key per country domain; descriptions are snippets." },
  { portal: "Adzuna", officialApi: true, method: "Official REST API (paid plan; 25 free test calls)", note: "Aggregates Polish job boards and employer sites; country code pl supported. Plans from GBP 8/month (Dec 2026)." },
  { portal: "Company career sites", officialApi: true, method: "Greenhouse / Lever public job-board APIs, RSS", note: "Official endpoints intended for publishing jobs." },
] as const;
