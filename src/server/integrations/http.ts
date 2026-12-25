/**
 * Polite HTTP client for integrations: identifies itself, enforces a minimum interval per host,
 * retries transient failures with exponential backoff, enforces timeouts and response size limits,
 * and never bypasses access controls (401/403/CAPTCHA pages are treated as permanent errors).
 */
import { SourceError } from "./types";

export interface HttpClientOptions {
  userAgent: string;
  minIntervalMs?: number;
  timeoutMs?: number;
  maxRetries?: number;
  maxBytes?: number;
  fetchImpl?: typeof fetch;
}

export interface HttpClient {
  getJson<T = unknown>(url: string, headers?: Record<string, string>, options?: { singleRequest?: boolean }): Promise<T>;
  getText(url: string, headers?: Record<string, string>): Promise<{ text: string; contentType: string; status: number }>;
  /** JSON POST for APIs whose search endpoint is POST-only (e.g. Jooble). */
  postJson<T = unknown>(url: string, body: unknown, headers?: Record<string, string>): Promise<T>;
}

const lastRequestAt = new Map<string, number>();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createHttpClient(opts: HttpClientOptions): HttpClient {
  const minInterval = opts.minIntervalMs ?? 1000;
  const timeout = opts.timeoutMs ?? 20_000;
  const maxRetries = opts.maxRetries ?? 3;
  const maxBytes = opts.maxBytes ?? 5 * 1024 * 1024;
  const doFetch = opts.fetchImpl ?? fetch;

  async function request(url: string, headers: Record<string, string> = {}, init: { method?: string; body?: string; singleRequest?: boolean } = {}) {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") throw new SourceError("Only http(s) URLs are allowed", false);
    const retries = init.singleRequest ? 0 : maxRetries;
    for (let attempt = 0; ; attempt++) {
      const last = lastRequestAt.get(u.host) ?? 0;
      const wait = last + minInterval - Date.now();
      if (wait > 0) await sleep(wait);
      lastRequestAt.set(u.host, Date.now());

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeout);
      try {
        const res = await doFetch(url, { method: init.method ?? "GET", body: init.body, headers: { "User-Agent": opts.userAgent, Accept: "application/json, text/html;q=0.9, */*;q=0.5", ...headers }, signal: ctrl.signal, redirect: init.singleRequest ? "error" : "follow" });
        if (res.status === 429 || res.status >= 500) {
          if (attempt >= retries) throw new SourceError(`HTTP ${res.status} from ${u.host}`, true);
          const retryAfter = Number(res.headers.get("retry-after"));
          await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 120) * 1000 : 2 ** attempt * 1500);
          continue;
        }
        if (res.status === 401 || res.status === 403) throw new SourceError(`Access denied by ${u.host} (HTTP ${res.status}). Check credentials; access restrictions are never bypassed.`, false);
        if (res.status === 404) throw new SourceError(`Not found: ${u.host}${u.pathname}`, false);
        if (!res.ok) throw new SourceError(`HTTP ${res.status} from ${u.host}`, false);
        const len = Number(res.headers.get("content-length") ?? 0);
        if (len > maxBytes) throw new SourceError("Response too large", false);
        const text = await res.text();
        if (text.length > maxBytes) throw new SourceError("Response too large", false);
        return { text, contentType: res.headers.get("content-type") ?? "", status: res.status };
      } catch (err) {
        if (err instanceof SourceError) throw err;
        if (attempt >= retries) throw new SourceError(`Network error contacting ${u.host}: ${err instanceof Error ? err.message : String(err)}`, true);
        await sleep(2 ** attempt * 1500);
      } finally {
        clearTimeout(timer);
      }
    }
  }

  const parse = <T,>(url: string, r: { text: string; contentType: string }): T => {
    try {
      return JSON.parse(r.text) as T;
    } catch {
      throw new SourceError(`Expected JSON from ${new URL(url).host} but got ${r.contentType || "unknown content"}`, true);
    }
  };

  return {
    async getJson<T>(url: string, headers?: Record<string, string>, options?: { singleRequest?: boolean }) {
      return parse<T>(url, await request(url, headers, options));
    },
    async postJson<T>(url: string, body: unknown, headers?: Record<string, string>) {
      return parse<T>(url, await request(url, { "Content-Type": "application/json", ...headers }, { method: "POST", body: JSON.stringify(body) }));
    },
    getText: (url: string, headers?: Record<string, string>) => request(url, headers),
  };
}
