import { z } from "zod";
import { baseJob, inferWorkModel, safeDate } from "../normalize";
import { SourceError, type JobSourceAdapter } from "../types";

const Config = z.object({ title: z.string().trim().min(1).max(150), limit: z.number().int().min(1).max(100) }).strict();
const Secrets = z.object({ apiKey: z.string().trim().regex(/^[!-~]+$/) });
const Page = z.object({ jobs: z.array(z.unknown()), sample: z.object({ size: z.number() }).optional() });
const Job = z.object({
  id: z.number().int().positive(), country: z.literal("US"), title: z.string().trim().min(1),
  organization: z.string().nullish(), url: z.string().url().startsWith("https://"),
  description_text: z.string().nullish(), posted_at: z.string().nullish(),
  locations: z.array(z.object({ label: z.string().nullish(), city: z.string().nullish() })).nullish(),
  work_arrangement: z.string().nullish(), remote: z.boolean().nullish(),
  salary: z.object({
    min: z.number().nullish(), max: z.number().nullish(), currency: z.string().nullish(), period: z.string().nullish(),
  }).nullish(),
});

function source(sample: boolean): JobSourceAdapter<z.infer<typeof Config>, z.infer<typeof Secrets>> {
  return {
    type: sample ? "thejobsapi_sample" : "thejobsapi",
    postingType: "thejobsapi",
    displayName: sample ? "The Jobs API: Try with free sample jobs" : "The Jobs API: Connect your account",
    description: sample
      ? "Search the shared US sample refreshed daily at midnight UTC. No login or key."
      : "Search US jobs by title. Each manual run uses account credits. Put apiKey in Secrets.",
    compliance: "Official REST API. Run this source individually for one page of results.",
    configSchema: Config,
    secretsSchema: sample ? null : Secrets,
    defaultIntervalMinutes: 1440,
    scheduled: false,
    async fetch(ctx) {
      const params = new URLSearchParams({ title: ctx.config.title, limit: String(ctx.config.limit) });
      const headers: Record<string, string> = {};
      if (!sample) {
        if (!ctx.secrets?.apiKey) throw new SourceError("Set apiKey in Secrets for The Jobs API", false);
        headers.Authorization = "Bearer " + ctx.secrets.apiKey;
        params.set("country", "US");
        params.set("description", "text");
      }
      const endpoint = sample ? "demo/jobs" : "jobs";
      const raw = await ctx.http.getJson(`https://api.thejobsapi.com/v1/${endpoint}?${params}`, headers, { singleRequest: true });
      const page = Page.safeParse(raw);
      if (!page.success) throw new SourceError("Invalid response from The Jobs API", false);
      const postings = [];
      const warnings = [];
      for (const row of page.data.jobs) {
        const result = Job.safeParse(row);
        if (!result.success) {
          warnings.push("Skipped an invalid posting from The Jobs API");
          continue;
        }
        const job = result.data;
        const period = job.salary?.period?.toLowerCase();
        const salaryPeriod = period === "year" || period === "month" || period === "week" || period === "day" || period === "hour" ? period : null;
        postings.push(baseJob({
          sourceType: "thejobsapi", externalId: String(job.id), title: job.title, url: job.url,
          companyName: job.organization ?? null, descriptionText: job.description_text ?? "",
          publishedAt: safeDate(job.posted_at), country: "US", city: job.locations?.[0]?.city ?? null,
          locationText: job.locations?.map((l) => l.label).filter(Boolean).join("; ") || null,
          workModel: inferWorkModel(job.work_arrangement ?? (job.remote ? "remote" : null)),
          salaryPeriod, salaryCurrency: salaryPeriod ? job.salary?.currency ?? null : null,
          salaryMin: salaryPeriod && job.salary?.min && job.salary.min > 0 ? job.salary.min : null,
          salaryMax: salaryPeriod && job.salary?.max && job.salary.max > 0 ? job.salary.max : null,
        }));
      }
      const pool = sample && page.data.sample ? ` (shared sample of ${page.data.sample.size})` : "";
      ctx.log("info", `The Jobs API fetched ${postings.length} US postings${pool}`);
      return { postings, warnings, complete: false };
    },
  };
}

export const theJobsApiSample = source(true);
export const theJobsApiAccount = source(false);
