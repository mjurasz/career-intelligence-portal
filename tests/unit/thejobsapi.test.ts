import { describe, expect, it, vi } from "vitest";
import { theJobsApiAccount, theJobsApiSample } from "@/server/integrations/adapters/thejobsapi";
import { formatSalary } from "@/lib/format";
import { toMonthly } from "@/server/domain/salary";
import { createHttpClient } from "@/server/integrations/http";

const config = { title: "C++ engineer", limit: 10 };
function setup(status = 200, salary = { min: 110000, currency: "USD", period: "YEAR", max: undefined as number | undefined }) {
  const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _options?: RequestInit) => Response.json({
    sample: { size: 500 },
    jobs: [null, {
      id: 42, country: "US", title: "C++ Engineer", organization: "Example", url: "https://example.org/jobs/42",
      locations: [{ label: "Austin, TX", city: "Austin" }], description_text: "Write C++.", remote: true,
      salary,
    }],
  }, { status }));
  const http = createHttpClient({ userAgent: "test", minIntervalMs: 0, fetchImpl });
  const ctx = { config, http, since: null, log: vi.fn(), queries: [], secrets: { apiKey: "test-only" } };
  return { fetchImpl, ctx };
}

describe("The Jobs API", () => {
  it("keeps the sample anonymous and never expires jobs absent from a partial page", async () => {
    const { ctx, fetchImpl } = setup();
    expect(theJobsApiSample.scheduled).toBe(false);
    expect(theJobsApiSample.secretsSchema).toBeNull();
    const result = await theJobsApiSample.fetch(ctx);
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, options] = fetchImpl.mock.calls[0];
    expect(String(url)).toBe("https://api.thejobsapi.com/v1/demo/jobs?title=C%2B%2B+engineer&limit=10");
    expect(new Headers(options?.headers).has("Authorization")).toBe(false);
    expect(result.complete).toBe(false);
    expect(result.warnings).toHaveLength(1);
    expect(result.postings[0]).toMatchObject({
      externalId: "42", city: "Austin", country: "US", workModel: "remote", salaryMin: 110000,
      salaryPeriod: "year", salaryCurrency: "USD", descriptionText: "Write C++.",
    });
    expect(ctx.log).toHaveBeenCalledWith("info", expect.stringContaining("500"));
  });

  it("keeps weekly ceilings distinct from monthly salary floors", async () => {
    const { ctx } = setup(200, { min: 0, max: 900, currency: "USD", period: "WEEK" });
    const [job] = (await theJobsApiSample.fetch(ctx)).postings;
    expect(job).toMatchObject({ salaryMin: null, salaryMax: 900, salaryPeriod: "week" });
    expect(formatSalary(job, "en")).toBe("up to 900 USD/wk");
    expect(formatSalary(job, "pl")).toBe("do 900 USD/tydz.");
    expect(toMonthly(job.salaryMax, job.salaryPeriod)).toBe(3900);
  });

  it("requires credentials for account searches and never redirects or retries", async () => {
    const { ctx, fetchImpl } = setup(503);
    expect(theJobsApiAccount.scheduled).toBe(false);
    await expect(theJobsApiAccount.fetch({ ...ctx, secrets: null })).rejects.toThrow("apiKey");
    expect(fetchImpl).not.toHaveBeenCalled();
    await expect(theJobsApiAccount.fetch(ctx)).rejects.toThrow("503");
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, options] = fetchImpl.mock.calls[0];
    expect(String(url)).toBe("https://api.thejobsapi.com/v1/jobs?title=C%2B%2B+engineer&limit=10&country=US&description=text");
    expect(options?.redirect).toBe("error");
    expect(new Headers(options?.headers).get("Authorization")).toBe("Bearer test-only");
  });
});
