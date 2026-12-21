import fs from "node:fs";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createHttpClient } from "@/server/integrations/http";
import { nfjSearchUrl, nofluffjobsAdapter, parseNfjOffer, parseNfjSearch } from "@/server/integrations/adapters/nofluffjobs";
import { parsePracujOffer, parsePracujSearch, pracujAdapter, pracujSearchUrl } from "@/server/integrations/adapters/pracuj";
import { importJobFromUrl } from "@/server/integrations/url-import";
import { SourceError } from "@/server/integrations/types";
import { clearRobotsCache } from "@/server/integrations/robots";

// Fixtures are trimmed copies of real pages saved in a browser (Dec 2026).
const fx = (name: string) => fs.readFileSync(path.join(__dirname, "../fixtures/html", name), "utf8");

beforeAll(() => {
  process.env.CIP_SCRAPE_MIN_INTERVAL_MS = "0";
});

function fakeHttp(routes: Record<string, { status?: number; body: string }>, seen: string[] = []) {
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const url = String(input);
    seen.push(url);
    const key = Object.keys(routes).sort((a, b) => b.length - a.length).find((k) => url.includes(k));
    if (!key) return new Response("not found", { status: 404 });
    return new Response(routes[key].body, { status: routes[key].status ?? 200, headers: { "content-type": "text/html" } });
  }) as typeof fetch;
  return createHttpClient({ userAgent: "test", minIntervalMs: 0, maxRetries: 0, fetchImpl });
}
const ctxBase = { since: null, secrets: null, queries: [] as string[], log: () => undefined, userAgent: "test" };

describe("pracuj.pl parsers", () => {
  it("parses search results from __NEXT_DATA__", () => {
    const jobs = parsePracujSearch(fx("pracuj-search.html"));
    expect(jobs.length).toBeGreaterThan(5);
    const j = jobs.find((x) => x.title === "Fullstack Python Software Engineer")!;
    expect(j.externalId).toBe("1005246563");
    expect(j.companyName).toBe("dotLinkers Sp. z o.o.");
    expect(j.url).toContain("oferta,1005246563");
    expect(j.salaryMin).toBe(38000);
    expect(j.salaryCurrency).toBe("PLN");
    expect(j.workModel).toBe("hybrid");
    expect(j.contractTypes).toEqual(["uop"]);
  });
  it("parses a full offer (Polish) with description sections", () => {
    const j = parsePracujOffer(fx("pracuj-offer-pl.html"), "https://www.pracuj.pl/praca/x,oferta,1005284395")!;
    expect(j.title).toBe("Senior DevOps Engineer");
    expect(j.companyName).toBe("ALTEN Polska");
    expect(j.city).toBe("Warszawa");
    expect(j.contractTypes).toEqual(expect.arrayContaining(["uop", "b2b"]));
    expect(j.descriptionText).toContain("Twój zakres obowiązków");
    expect(j.descriptionText.length).toBeGreaterThan(1000);
  });
  it("parses salary from an English offer", () => {
    const j = parsePracujOffer(fx("pracuj-offer-en.html"), "https://www.pracuj.pl/praca/x,oferta,1005285125")!;
    expect([j.salaryMin, j.salaryMax, j.salaryCurrency, j.salaryPeriod]).toEqual([18000, 22000, "PLN", "month"]);
    expect(j.workModel).toBe("remote");
    expect(j.language).toBe("en");
  });
  it("builds search URLs", () => {
    expect(pracujSearchUrl(pracujAdapter.configSchema.parse({ location: "Warszawa" }), "product manager", 2)).toBe("https://it.pracuj.pl/praca/product%20manager;kw/warszawa;wp?rd=30&pn=2");
  });
});

describe("no fluff jobs parsers", () => {
  it("parses listing items", () => {
    const jobs = parseNfjSearch(fx("nfj-search.html"));
    expect(jobs).toHaveLength(6);
    expect(jobs[0]).toMatchObject({ externalId: "technical-product-manager-oosd-tpconnects-technologies-warszawa-1", companyName: "TPConnects Technologies", city: "Warszawa", workModel: "hybrid", salaryMin: 17000, salaryMax: 25000, salaryPeriod: "month" });
    const hourly = jobs.find((j) => j.salaryPeriod === "hour")!;
    expect(hourly.workModel).toBe("remote");
    expect(hourly.contractTypes).toEqual(["b2b"]);
  });
  it("parses an offer page", () => {
    const j = parseNfjOffer(fx("nfj-offer.html"), "https://nofluffjobs.com/pl/job/x")!;
    expect(j.externalId).toBe("technical-product-manager-tpconnects-technologies-warsaw");
    expect(j.companyName).toBe("TPConnects Technologies");
    expect(j.descriptionText).toContain("Zakres obowiązków");
    expect(j.descriptionText).not.toContain("Oryginalny tekst");
    expect(j.salaryMin).toBe(17000);
  });
  it("builds criteria search URLs", () => {
    expect(nfjSearchUrl("Product Manager")).toBe("https://nofluffjobs.com/pl/?criteria=jobPosition%3D'product%20manager'");
  });
});

describe("experimental scraper adapters", () => {
  beforeEach(() => clearRobotsCache());
  it("pracuj: fetches search, then details only for unknown offers", async () => {
    const seen: string[] = [];
    const http = fakeHttp({ "/robots.txt": { body: "User-agent: *\nAllow: /" }, "/praca/python;kw": { body: fx("pracuj-search.html") }, ",oferta,": { body: fx("pracuj-offer-pl.html") } }, seen);
    const cfg = pracujAdapter.configSchema.parse({ queries: ["python"], useDiscoveryQueries: false, maxDetailsPerRun: 2 });
    const all = parsePracujSearch(fx("pracuj-search.html"));
    const res = await pracujAdapter.fetch({ ...ctxBase, http, config: cfg, knownExternalIds: new Set([all[0].externalId]) });
    expect(res.postings.length).toBe(all.length);
    const offerCalls = seen.filter((u) => u.includes(",oferta,"));
    expect(offerCalls).toHaveLength(2);
    expect(offerCalls.some((u) => u.includes(all[0].externalId))).toBe(false);
  });
  it("stops when robots.txt disallows", async () => {
    const http = fakeHttp({ "/robots.txt": { body: "User-agent: *\nDisallow: /praca/" } });
    const cfg = pracujAdapter.configSchema.parse({ queries: ["python"], useDiscoveryQueries: false });
    await expect(pracujAdapter.fetch({ ...ctxBase, http, config: cfg })).rejects.toThrow(/robots\.txt/);
  });
  it("stops on a CAPTCHA / browser check and does not retry", async () => {
    const http = fakeHttp({ "/robots.txt": { body: "" }, "nofluffjobs.com/pl/": { body: "<html><title>Just a moment...</title><div class='cf-chl'></div></html>" } });
    const cfg = nofluffjobsAdapter.configSchema.parse({ queries: ["pm"], useDiscoveryQueries: false });
    const err = await nofluffjobsAdapter.fetch({ ...ctxBase, http, config: cfg }).catch((e) => e);
    expect(err).toBeInstanceOf(SourceError);
    expect((err as SourceError).retryable).toBe(false);
    expect(String(err.message)).toMatch(/never bypasses/);
  });
  it("rejects search URLs from other hosts", async () => {
    const cfg = nofluffjobsAdapter.configSchema.parse({ searchUrls: ["https://example.com/jobs"] });
    await expect(nofluffjobsAdapter.fetch({ ...ctxBase, http: fakeHttp({}), config: cfg })).rejects.toThrow(/Not a No Fluff Jobs URL/);
  });
  it("URL import of a Pracuj.pl offer uses the full page data (JSON-LD has no description)", async () => {
    const http = fakeHttp({ "/robots.txt": { body: "" }, ",oferta,": { body: fx("pracuj-offer-pl.html") } });
    const j = await importJobFromUrl(http, "https://www.pracuj.pl/praca/senior-devops-engineer-warszawa,oferta,1005284395", "test");
    expect(j.sourceType).toBe("url");
    expect(j.companyName).toBe("ALTEN Polska");
    expect(j.descriptionText.length).toBeGreaterThan(1000);
  });
});
