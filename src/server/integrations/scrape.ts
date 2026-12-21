/**
 * Shared guard rails for EXPERIMENTAL HTML scrapers (Pracuj.pl, No Fluff Jobs).
 *
 * These portals publish no public API and their terms likely forbid automated collection.
 * Scrapers are therefore opt-in, labelled experimental in the UI, meant for low-volume personal
 * testing, and they stop (never bypass) on robots.txt disallow, CAPTCHA or browser-check pages.
 */
import type { HttpClient } from "./http";
import { isAllowedByRobots } from "./robots";
import { SourceError } from "./types";

/** Minimum gap between two requests to the same portal (override only for tests). */
export const scrapeMinIntervalMs = () => Number(process.env.CIP_SCRAPE_MIN_INTERVAL_MS ?? 5000);

const CHALLENGE_PATTERNS = /captcha|cf-challenge|cf-chl|challenge-platform|are you a robot|just a moment\.\.\.|nie wspieramy twojej przeglądarki|access denied|attention required/i;

/** true when the HTML looks like a CAPTCHA / browser-check / bot-wall page instead of content. */
export function looksLikeChallenge(html: string): boolean {
  return CHALLENGE_PATTERNS.test(html.slice(0, 30_000));
}

/**
 * Fetch one HTML page for a scraper: checks robots.txt first, then fetches, then rejects
 * challenge pages. Errors are non-retryable so the scheduler backs off instead of hammering.
 */
const lastScrapeAt = new Map<string, number>();

export async function fetchHtmlPolitely(http: HttpClient, url: string, userAgent: string, minIntervalMs = scrapeMinIntervalMs()): Promise<string> {
  const host = new URL(url).host;
  const wait = (lastScrapeAt.get(host) ?? 0) + minIntervalMs - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastScrapeAt.set(host, Date.now());
  if (!(await isAllowedByRobots(http, url, userAgent))) {
    throw new SourceError(`robots.txt of ${new URL(url).host} disallows this page; scraping stopped.`, false);
  }
  const r = await http.getText(url, { Accept: "text/html,application/xhtml+xml" });
  if (looksLikeChallenge(r.text)) {
    throw new SourceError(`${new URL(url).host} returned a CAPTCHA or browser check. CIP never bypasses these; scraping stopped.`, false);
  }
  return r.text;
}

/** Extract the JSON payload of a <script id="..."> tag (e.g. __NEXT_DATA__ or Angular serverApp-state). */
export function extractScriptJson<T = unknown>(html: string, id: string): T | null {
  const re = new RegExp(`<script[^>]*id=["']${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["'][^>]*>([\\s\\S]*?)</script>`, "i");
  const m = html.match(re);
  if (!m) return null;
  const raw = m[1].trim().replace(/&q;/g, '"').replace(/&a;/g, "&").replace(/&s;/g, "'").replace(/&l;/g, "<").replace(/&g;/g, ">");
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
