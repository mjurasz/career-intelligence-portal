import path from "node:path";
import { describe, expect, it } from "vitest";
import { createLinkedinAdapter, mapJobSpyJob, runJobSpy, type JobSpyRequest, type JobSpyResponse } from "@/server/integrations/adapters/linkedin";

const job = {
  id: "4123456789", title: "IT Project Manager (Hybrid)", company: "Example Bank", location: "Warsaw, Mazowieckie, Poland", is_remote: false, date_posted: "2026-12-20",
  description: "<div>\n <p>\n  Prowadzenie projekt&oacute;w IT, wsp&oacute;&lstrok;praca z zespo&lstrok;ami (&zdot;, &cacute;, &eogon;).\n </p>\n <ul>\n  <li>\n   Umowa o pracę lub B2B\n  </li>\n </ul>\n</div>",
};
const response = (over: Partial<JobSpyResponse> = {}): JobSpyResponse => ({ jobs: [job], found: 1, skippedKnown: 0, error: null, blocked: false, warnings: [], ...over });

function run(config: unknown, result: JobSpyResponse, ctx: { queries?: string[]; known?: string[] } = {}) {
  const requests: JobSpyRequest[] = [];
  const adapter = createLinkedinAdapter(async (r) => { requests.push(r); return result; });
  const promise = adapter.fetch({ config: adapter.configSchema.parse(config), secrets: null, queries: ctx.queries ?? [], since: null, http: null as never, knownExternalIds: new Set(ctx.known), log: () => undefined });
  return { requests, promise };
}

describe("LinkedIn adapter (JobSpy)", () => {
  it("maps an offer with its full text", () => {
    const j = mapJobSpyJob(job);
    expect(j).toMatchObject({ externalId: "4123456789", sourceType: "linkedin", url: "https://www.linkedin.com/jobs/view/4123456789/", companyName: "Example Bank", city: "Warsaw", country: "Poland", workModel: "hybrid", salaryMin: null, salaryPeriod: null });
    expect(j.contractTypes.sort()).toEqual(["b2b", "uop"]);
    expect(j.descriptionText).toBe("Prowadzenie projektów IT, współpraca z zespołami (ż, ć, ę).\n• Umowa o pracę lub B2B");
    expect(j.publishedAt?.toISOString()).toContain("2026-12-20");
  });
  it("keeps stated salaries and treats a single place as a country", () => {
    const j = mapJobSpyJob({ ...job, title: "Architect", location: "Poland", is_remote: true, interval: "yearly", min_amount: 60000, max_amount: 80000, currency: "EUR" });
    expect(j).toMatchObject({ city: null, country: "Poland", workModel: "remote", salaryMin: 60000, salaryMax: 80000, salaryCurrency: "EUR", salaryPeriod: "year" });
  });
  it("searches the phrases from the profile and passes known offers", async () => {
    const { requests, promise } = run({ queries: ["PMO"], maxQueries: 2, locations: ["Poland", "Warsaw"] }, response(), { queries: ["IT Project Manager", "Product Owner"], known: ["1"] });
    const r = await promise;
    expect(requests[0].searches.map((s) => `${s.query}@${s.location}`)).toEqual(["PMO@Poland", "PMO@Warsaw", "IT Project Manager@Poland", "IT Project Manager@Warsaw"]);
    expect(requests[0].knownIds).toEqual(["1"]);
    expect(requests[0].hoursOld).toBe(336);
    expect(requests[0].searchIntervalSeconds).toBeGreaterThanOrEqual(15);
    expect(r).toMatchObject({ complete: false, warnings: [] });
    expect(r.postings).toHaveLength(1);
  });
  it("keeps offers read before a block, and fails when there are none", async () => {
    const partial = await run({}, response({ error: "response status code 429", blocked: true }), { queries: ["a"] }).promise;
    expect(partial.postings).toHaveLength(1);
    expect(partial.warnings[0]).toMatch(/limiting requests/);
    await expect(run({}, response({ jobs: [], error: "response status code 429", blocked: true }), { queries: ["a"] }).promise).rejects.toMatchObject({ retryable: true });
  });
  it("needs a search phrase", async () => {
    await expect(run({}, response()).promise).rejects.toThrow(/No search phrases/);
  });
});

describe("JobSpy process", () => {
  const script = path.join(__dirname, "../fixtures/fake-jobspy.mjs");
  const request = (query: string): JobSpyRequest => ({ searches: [{ query, location: "Poland", distance: null }], hoursOld: 24, resultsPerSearch: 1, maxDetails: 1, knownIds: [], minIntervalSeconds: 0, searchIntervalSeconds: 0, rateLimitPauseSeconds: 0, maxSeconds: 60 });
  it("exchanges JSON without handing over the app's secrets", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    const r = await runJobSpy(request("ok"), process.execPath, script);
    delete process.env.ANTHROPIC_API_KEY;
    expect(r.warnings).toEqual(["secret visible: false", "zażółć"]);
  });
  it("explains a missing Python, a missing JobSpy and unexpected output", async () => {
    await expect(runJobSpy(request("ok"), "/nonexistent/python", script)).rejects.toMatchObject({ retryable: false, message: expect.stringContaining("Python not found") });
    await expect(runJobSpy(request("missing"), process.execPath, script)).rejects.toMatchObject({ retryable: false, message: expect.stringContaining("not installed") });
    await expect(runJobSpy(request("garbage"), process.execPath, script)).rejects.toThrow(/unexpected result/);
  });
});
