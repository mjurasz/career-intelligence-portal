import http from "node:http";
import type { AddressInfo } from "node:net";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { afterEach, describe, expect, it } from "vitest";
import { createLinkedinAccountAdapter, parseAccountJob, titlesFromSearch } from "@/server/integrations/adapters/linkedin-account";
import { connectLinkedinMcp, LinkedinMcpError, type LinkedinMcp, type McpResult } from "@/server/integrations/linkedin-mcp-client";

// Invented page texts in the shape linkedin-mcp-server returns (visible text of the offer page).
const body = "Prowadzenie projektów IT w sektorze finansowym, budżet i harmonogram.\nUmowa o pracę lub B2B. Doświadczenie w PRINCE2 mile widziane w codziennej pracy.";
const page = (title = "Senior IT Project Manager") => ({
  sections: { job_posting: `Example Bank logo\nExample Bank\nShare\nShow more options\n${title}\nWarsaw, Mazowieckie, Poland · 2 days ago · Over 100 applicants\nPromoted by hirer\nHybrid\nFull-time\nEasy Apply\nSave\nAbout the job\n${body}\n… more\nSet alert for similar jobs\nMore jobs\nOther offer` },
  references: { job_posting: [{ kind: "company", url: "/company/example/", text: "Example Bank", context: "job posting" }] },
});
const now = new Date("2026-12-22T12:00:00Z");

describe("offer page text", () => {
  it("reads title, company, place, age and the full description", () => {
    const j = parseAccountJob("42", page(), undefined, now)!;
    expect(j).toMatchObject({ externalId: "42", sourceType: "linkedin", title: "Senior IT Project Manager", companyName: "Example Bank", city: "Warsaw", country: "Poland", workModel: "hybrid", descriptionText: body });
    expect(j.publishedAt?.toISOString()).toBe("2026-12-20T12:00:00.000Z");
    expect(j.contractTypes.sort()).toEqual(["b2b", "uop"]);
  });
  it("prefers the title from the results, and works without a company link or place line", () => {
    const titles = titlesFromSearch([{ kind: "job", url: "/jobs/view/42/", text: "PMO Lead with verification" }, { kind: "job", url: "/jobs/view/43/", text: "Easy Apply" }]);
    expect([...titles]).toEqual([["42", "PMO Lead"]]);
    const bare = { sections: { job_posting: `PMO Lead\nAbout the job\n${body}` } };
    expect(parseAccountJob("42", bare, "PMO Lead", now)).toMatchObject({ title: "PMO Lead", companyName: null, locationText: null });
    expect(parseAccountJob("42", bare, undefined, now)).toMatchObject({ title: "PMO Lead", companyName: null });
  });
  it("reads a page in Polish, with or without a heading it knows", () => {
    const pl = (heading: string) => ({
      sections: { job_posting: `Logo firmy Example Bank\nExample Bank\nUdostępnij\nPokaż więcej opcji\nKierownik projektu IT\nWarszawa, Mazowieckie, Polska · 2 tygodnie temu · Ponad 100 kandydatów\nHybrydowo\nPełny etat\nAplikuj\nZapisz\n${heading}\n${body}\nPoszukujemy osoby, która poprowadzi zespół projektowy i będzie raportować do zarządu banku.\n… więcej\nInna oferta\nInny Bank` },
      references: { job_posting: [{ kind: "job", url: "/jobs/view/77/", text: "Inna oferta", context: "similar job" }] },
    });
    for (const heading of ["Informacje o ofercie pracy", "Nieznany nagłówek"]) {
      const j = parseAccountJob("42", pl(heading), undefined, now)!;
      expect(j).toMatchObject({ title: "Kierownik projektu IT", companyName: "Example Bank", city: "Warszawa", country: "Polska", workModel: "hybrid" });
      expect(j.publishedAt?.toISOString()).toBe("2026-12-08T12:00:00.000Z");
      expect(j.descriptionText).toContain(body);
      expect(j.descriptionText).toMatch(/zarządu banku\.$/);
    }
  });
  it("reads the layout with company and place under the title, and separators on their own lines", () => {
    const j = parseAccountJob("42", { sections: { job_posting: `Engineer\nAcme · Paris\nSave\nAbout the job\n${body}` } }, undefined, now)!;
    expect(j).toMatchObject({ title: "Engineer", companyName: "Acme", locationText: "Paris" });
    const split = parseAccountJob("42", { sections: { job_posting: `Acme\nEngineer\nParis, France\n·\n3 days ago\n·\n5 applicants\nAbout the job\n${body}` } }, undefined, now)!;
    expect(split).toMatchObject({ title: "Engineer", companyName: "Acme", city: "Paris", country: "France" });
  });
  it("rejects a page without a description", () => {
    expect(parseAccountJob("42", { sections: { job_posting: "Example Bank\nPM\nWarsaw · 2 days ago · 5 applicants" } })).toBeNull();
  });
});

function setup(handlers: { search?: (i: { keywords: string; location?: string }) => McpResult; job?: (id: string) => McpResult }) {
  const calls: string[] = [];
  const pauses: number[] = [];
  const mcp: LinkedinMcp = {
    searchJobs: async (i) => { calls.push(`search:${i.keywords}@${i.location ?? "-"}`); return handlers.search?.(i) ?? { job_ids: [] }; },
    getJob: async (id) => { calls.push(`job:${id}`); return handlers.job?.(id) ?? page(); },
    close: async () => void calls.push("close"),
  };
  const adapter = createLinkedinAccountAdapter({ connect: async () => mcp, sleep: async (ms) => void pauses.push(ms) });
  const fetch = (config: unknown, known: string[] = []) => adapter.fetch({ config: adapter.configSchema.parse(config), secrets: null, queries: ["PM"], since: null, http: null as never, knownExternalIds: new Set(known), log: () => undefined });
  return { calls, pauses, fetch };
}

describe("LinkedIn account adapter", () => {
  it("opens only new offers up to the limit, with a pause before every request but the first", async () => {
    const { calls, pauses, fetch } = setup({ search: () => ({ job_ids: ["1", "2", "3", "4"] }) });
    const r = await fetch({ maxDetailsPerRun: 2 }, ["1"]);
    expect(calls).toEqual(["search:PM@Poland", "job:2", "job:3", "close"]);
    expect(pauses).toHaveLength(2);
    expect(Math.min(...pauses)).toBeGreaterThanOrEqual(20_000);
    expect(r.postings.map((p) => p.externalId)).toEqual(["2", "3"]);
    expect(r.warnings).toEqual([]);
  });
  it("puts the place in the phrase when LinkedIn drops the filter", async () => {
    const { calls, fetch } = setup({ search: (i) => (i.location ? { job_ids: ["9"], section_errors: { search_results: { error_type: "filters_dropped", error_message: "LinkedIn did not keep location (landed on x), so" } } } : { job_ids: ["1"] }) });
    const r = await fetch({ queries: ["PMO"] });
    expect(calls).toEqual(["search:PMO@Poland", "search:PMO in Poland@-", "search:PM in Poland@-", "job:1", "close"]);
    expect(r.postings).toHaveLength(1);
  });
  it("stops at a rate limit and keeps what was read", async () => {
    const { calls, fetch } = setup({ search: () => ({ job_ids: ["1", "2", "3"] }), job: (id) => (id === "2" ? { section_errors: { job_posting: { error_type: "rate_limit" } } } : page()) });
    const r = await fetch({});
    expect(calls).toEqual(["search:PM@Poland", "job:1", "job:2", "close"]);
    expect(r.postings).toHaveLength(1);
    expect(r.warnings[0]).toMatch(/limiting requests/);
  });
  it("gives up after three unreadable offers and returns the text of the first", async () => {
    const { calls, fetch } = setup({ search: () => ({ job_ids: ["1", "2", "3", "4", "5"] }), job: (id) => ({ sections: { job_posting: `Page ${id}` } }) });
    const r = await fetch({});
    expect(calls).toEqual(["search:PM@Poland", "job:1", "job:2", "job:3", "close"]);
    expect(r).toMatchObject({ postings: [], unreadText: "Page 1" });
    expect(r.warnings).toEqual([expect.stringMatching(/^3 offers could not be read.*spare your account$/)]);
  });
  it("asks for a sign-in, and pauses the source when the account is restricted", async () => {
    const fail = (code: string) => setup({ search: () => { throw new LinkedinMcpError("x", code); } });
    const auth = fail("auth_required");
    await expect(auth.fetch({ queries: ["a", "b"] })).rejects.toMatchObject({ retryable: true, message: expect.stringContaining("sign in") });
    expect(auth.calls).toEqual(["search:a@Poland", "close"]);
    await expect(fail("account_restricted").fetch({})).rejects.toMatchObject({ retryable: false });
  });
});

describe("linkedin-mcp-server client", () => {
  let server: http.Server | undefined;
  afterEach(() => void server?.close());
  async function start() {
    server = http.createServer(async (req, res) => {
      if (req.headers.authorization !== "Bearer good") return void res.writeHead(401).end();
      const mcp = new McpServer({ name: "fake", version: "1" });
      mcp.registerTool("search_jobs", {}, async () => ({ content: [{ type: "text" as const, text: '{"job_ids":["7"]}' }] }));
      mcp.registerTool("get_job_details", {}, async () => ({ isError: true, content: [{ type: "text" as const, text: "Session expired\ndetails" }], _meta: { "linkedin.dev/error": { v: 1, code: "auth_required" } } }));
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      await mcp.connect(transport);
      await transport.handleRequest(req, res);
    });
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
  }
  it("returns results and the server's error codes", async () => {
    const c = await connectLinkedinMcp(await start(), "good");
    expect(await c.searchJobs({ keywords: "PM", datePosted: "past_week", maxPages: 1 })).toEqual({ job_ids: ["7"] });
    await expect(c.getJob("7")).rejects.toMatchObject({ code: "auth_required", message: "Session expired" });
    await c.close();
  });
  it("explains a missing setup, a wrong token and a stopped server", async () => {
    await expect(connectLinkedinMcp(undefined, "x")).rejects.toThrow(/not set up/);
    await expect(connectLinkedinMcp(await start(), "bad")).rejects.toThrow(/rejected the token/);
    await expect(connectLinkedinMcp("http://127.0.0.1:1/mcp", "x")).rejects.toThrow(/not running/);
  });
});
