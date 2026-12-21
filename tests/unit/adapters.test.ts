import { describe, expect, it } from "vitest";
import { adzunaAdapter } from "@/server/integrations/adapters/adzuna";
import { joobleAdapter, parseJoobleSalary } from "@/server/integrations/adapters/jooble";
import { greenhouseAdapter } from "@/server/integrations/adapters/greenhouse";
import { leverAdapter } from "@/server/integrations/adapters/lever";
import { parseFeed, rssAdapter } from "@/server/integrations/adapters/rss";
import { parseAlertEmail } from "@/server/integrations/email-alerts";
import { extractJobFromHtml, importJobFromUrl } from "@/server/integrations/url-import";
import { createHttpClient } from "@/server/integrations/http";
import { joobleResponse, adzunaPage, alertEmailHtml, atomFeed, greenhouseBoard, jobPostingHtml, leverPostings, rssFeed } from "../fixtures/sources";

function fakeFetch(routes: Record<string, { status?: number; body: string | object; type?: string }>, seen: string[] = []): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    seen.push(url);
    const key = Object.keys(routes).find((k) => url.includes(k));
    if (!key) return new Response("not found", { status: 404 });
    const r = routes[key];
    const body = typeof r.body === "string" ? r.body : JSON.stringify(r.body);
    return new Response(body, { status: r.status ?? 200, headers: { "content-type": r.type ?? (typeof r.body === "string" ? "text/html" : "application/json") } });
  }) as typeof fetch;
}
const http = (routes: Parameters<typeof fakeFetch>[0], seen?: string[]) => createHttpClient({ userAgent: "test", minIntervalMs: 0, maxRetries: 0, fetchImpl: fakeFetch(routes, seen) });
const ctxBase = { since: null, log: () => undefined };

describe("adzuna adapter", () => {
  it("queries the official endpoint and normalises results", async () => {
    const seen: string[] = [];
    const res = await adzunaAdapter.fetch({ ...ctxBase, http: http({ "api.adzuna.com/v1/api/jobs/pl/search/1": { body: adzunaPage } }, seen), queries: ["solution architect"], secrets: { appId: "id", appKey: "key" }, config: adzunaAdapter.configSchema.parse({ maxPagesPerQuery: 1 }) });
    expect(seen[0]).toContain("what=solution+architect");
    expect(seen[0]).toContain("max_days_old=7");
    expect(res.postings).toHaveLength(2);
    const p = res.postings[0];
    expect(p.title).toBe("Senior Solution Architect");
    expect(p.companyName).toBe("Example Bank S.A.");
    expect(p.city).toBe("Warszawa");
    expect(p.workModel).toBe("hybrid");
    expect(p.contractTypes).toEqual(expect.arrayContaining(["b2b", "uop"]));
    expect(p.salaryPeriod).toBe("year");
    expect(p.salaryCurrency).toBe("PLN");
    expect(res.complete).toBe(false);
  });
  it("fails clearly without credentials", async () => {
    await expect(adzunaAdapter.fetch({ ...ctxBase, http: http({}), queries: ["x"], secrets: null, config: adzunaAdapter.configSchema.parse({}) })).rejects.toThrow(/app_id/);
  });
});

describe("greenhouse adapter", () => {
  it("decodes HTML content and marks the listing complete", async () => {
    const res = await greenhouseAdapter.fetch({ ...ctxBase, http: http({ "boards-api.greenhouse.io/v1/boards/example/jobs?content=true": { body: greenhouseBoard } }), queries: [], secrets: null, config: { boards: [{ token: "example", companyName: "Example" }], locationFilter: [] } });
    expect(res.complete).toBe(true);
    expect(res.postings[0].descriptionText).toContain("enterprise architecture");
    expect(res.postings[0].workModel).toBe("remote");
    expect(res.postings[0].externalId).toBe("example:900001");
  });
});

describe("lever adapter", () => {
  it("maps salary range, workplace type and lists", async () => {
    const res = await leverAdapter.fetch({ ...ctxBase, http: http({ "api.lever.co/v0/postings/example?mode=json": { body: leverPostings } }), queries: [], secrets: null, config: { sites: [{ site: "example", region: "global" }] } });
    const p = res.postings[0];
    expect(p.workModel).toBe("hybrid");
    expect(p.salaryMin).toBe(25000);
    expect(p.salaryPeriod).toBe("month");
    expect(p.descriptionText).toContain("SAP SuccessFactors");
    expect(p.contractTypes).toContain("b2b");
  });
});

describe("rss adapter", () => {
  it("parses RSS 2.0 and Atom", async () => {
    expect(parseFeed(rssFeed)[0].title).toBe("Business Analyst (k/m)");
    expect(parseFeed(atomFeed)[0].link).toBe("https://example.org/j/7");
    const res = await rssAdapter.fetch({ ...ctxBase, http: http({ "careers.example.com/feed": { body: rssFeed, type: "application/rss+xml" } }), queries: [], secrets: null, config: { feeds: [{ url: "https://careers.example.com/feed", companyName: "Example" }] } });
    expect(res.postings[0].workModel).toBe("remote");
  });
});

describe("e-mail alert parser", () => {
  it("extracts offers from LinkedIn, Pracuj.pl (tracking link), No Fluff Jobs and Bulldogjob", () => {
    const jobs = parseAlertEmail({ subject: "Job alert", html: alertEmailHtml, date: new Date("2026-12-20") });
    const ids = jobs.map((j) => j.externalId).sort();
    expect(ids).toEqual(["bulldogjob:123456", "linkedin:4123456789", "nofluffjobs:product-owner-example-remote-1", "pracuj:1004567890"]);
    const li = jobs.find((j) => j.externalId.startsWith("linkedin"))!;
    expect(li.title).toBe("Solution Architect");
    expect(li.url).toBe("https://www.linkedin.com/jobs/view/4123456789/");
    expect(jobs.find((j) => j.externalId.startsWith("pracuj"))!.title).toBe("Kierownik projektów IT");
    expect(jobs.find((j) => j.externalId.startsWith("bulldogjob"))!.title).toMatch(/title in e-mail not recognised/);
  });
});

describe("URL import", () => {
  it("extracts schema.org JobPosting JSON-LD", () => {
    const j = extractJobFromHtml(jobPostingHtml, "https://example.pl/oferta/1");
    expect(j.title).toBe("Architekt rozwiązań IT");
    expect(j.companyName).toBe("Przykładowa Firma Sp. z o.o.");
    expect(j.city).toBe("Gdańsk");
    expect(j.salaryMin).toBe(22000);
    expect(j.salaryPeriod).toBe("month");
    expect(j.workModel).toBe("hybrid");
    expect(j.expiresAt?.toISOString().slice(0, 10)).toBe("2027-01-15");
  });
  it("refuses policy-blocked sites and robots.txt disallowed pages", async () => {
    await expect(importJobFromUrl(http({}), "https://www.linkedin.com/jobs/view/1/", "test")).rejects.toThrow(/does not permit/);
    const h = http({ "/robots.txt": { body: "User-agent: *\nDisallow: /oferta", type: "text/plain" }, "/oferta/1": { body: jobPostingHtml } });
    await expect(importJobFromUrl(h, "https://example.pl/oferta/1", "test")).rejects.toThrow(/robots/);
  });
  it("refuses private network targets (SSRF)", async () => {
    await expect(importJobFromUrl(http({}), "http://127.0.0.1/admin", "test")).rejects.toThrow(/Private/);
  });
});

describe("jooble adapter", () => {
  it("POSTs the documented payload to the country host and normalises results", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return new Response(JSON.stringify(joobleResponse), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const res = await joobleAdapter.fetch({ ...ctxBase, http: createHttpClient({ userAgent: "test", minIntervalMs: 0, maxRetries: 0, fetchImpl }), queries: ["project manager"], secrets: { apiKey: "test-key-123" }, config: joobleAdapter.configSchema.parse({}) });
    expect(calls[0].url).toBe("https://pl.jooble.org/api/test-key-123");
    expect(calls[0].init?.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init?.body))).toMatchObject({ keywords: "project manager", location: "Polska", page: 1 });
    expect(res.postings).toHaveLength(2);
    const a = res.postings.find((p) => p.externalId === "9001")!;
    expect(a).toMatchObject({ sourceType: "jooble", city: "Warszawa", salaryMin: 18000, salaryMax: 24000, salaryCurrency: "PLN", salaryPeriod: "month", workModel: "hybrid", contractTypes: ["b2b"] });
    expect(res.postings.find((p) => p.externalId === "9002")!.salaryMin).toBeNull();
  });
  it("requires an API key and rejects non-Jooble hosts", async () => {
    await expect(joobleAdapter.fetch({ ...ctxBase, http: http({}), queries: ["x"], secrets: null, config: joobleAdapter.configSchema.parse({}) })).rejects.toThrow(/API key/);
    expect(() => joobleAdapter.configSchema.parse({ apiHost: "evil.example.com" })).toThrow();
  });
  it("parses salary strings", () => {
    expect(parseJoobleSalary("25 - 40 zł/godz.")).toEqual({ min: 25, max: 40, currency: "PLN", period: "hour" });
    expect(parseJoobleSalary("120 000 PLN rocznie")).toEqual({ min: 120000, max: null, currency: "PLN", period: "year" });
    expect(parseJoobleSalary("")).toEqual({ min: null, max: null, currency: null, period: null });
  });
});
