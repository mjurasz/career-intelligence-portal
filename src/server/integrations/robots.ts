/** robots.txt compliance for user-initiated single-page imports. */
import robotsParser from "robots-parser";
import type { HttpClient } from "./http";

const cache = new Map<string, { at: number; robots: ReturnType<typeof robotsParser> | null }>();

/** Domains where fetching is disabled by policy (login walls / terms prohibit automated access). */
export const POLICY_BLOCKED_DOMAINS = ["linkedin.com"];

export function isPolicyBlocked(url: string): boolean {
  const host = new URL(url).hostname.toLowerCase();
  return POLICY_BLOCKED_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
}

export async function isAllowedByRobots(http: HttpClient, url: string, userAgent: string): Promise<boolean> {
  const u = new URL(url);
  const key = u.origin;
  let entry = cache.get(key);
  if (!entry || Date.now() - entry.at > 6 * 3600_000) {
    try {
      const r = await http.getText(`${u.origin}/robots.txt`);
      entry = { at: Date.now(), robots: robotsParser(`${u.origin}/robots.txt`, r.text) };
    } catch {
      entry = { at: Date.now(), robots: null }; // no robots.txt → allowed
    }
    cache.set(key, entry);
  }
  return entry.robots ? entry.robots.isAllowed(url, userAgent) !== false : true;
}

/** Test helper: forget cached robots.txt files. */
export function clearRobotsCache() {
  cache.clear();
}
