/**
 * Lever Postings API – public, unauthenticated endpoint used by company career pages
 * (https://api.lever.co/v0/postings/{site}?mode=json; EU accounts: api.eu.lever.co).
 */
import { z } from "zod";
import { htmlToText } from "@/server/domain/text";
import type { JobSourceAdapter } from "../types";
import { SourceError } from "../types";
import { baseJob, inferContractTypes, inferWorkModel, safeDate, splitLocation } from "../normalize";

const Config = z.object({
  sites: z.array(z.object({ site: z.string().regex(/^[a-z0-9_-]+$/i), companyName: z.string().optional(), region: z.enum(["global", "eu"]).default("global") })).min(1),
});

interface LeverPosting {
  id: string;
  text: string;
  hostedUrl?: string;
  createdAt?: number;
  descriptionPlain?: string;
  description?: string;
  additionalPlain?: string;
  lists?: { text: string; content: string }[];
  categories?: { location?: string; commitment?: string; team?: string; allLocations?: string[] };
  workplaceType?: string;
  salaryRange?: { min?: number; max?: number; currency?: string; interval?: string };
}

const INTERVAL: Record<string, "year" | "month" | "hour" | "day"> = { "per-year-salary": "year", "per-month-salary": "month", "per-hour-wage": "hour", "per-day-wage": "day" };

export const leverAdapter: JobSourceAdapter<z.infer<typeof Config>, Record<string, string>> = {
  type: "lever",
  displayName: "Lever company job boards",
  description: "Company career pages hosted on Lever (site name from jobs.lever.co/<site>).",
  compliance: "Public Postings API intended for publishing company job listings; no authentication for GET.",
  configSchema: Config as never,
  secretsSchema: null,
  defaultIntervalMinutes: 720,
  scheduled: true,
  async fetch(ctx) {
    const postings = [];
    const warnings: string[] = [];
    for (const s of ctx.config.sites) {
      const host = s.region === "eu" ? "api.eu.lever.co" : "api.lever.co";
      try {
        const data = await ctx.http.getJson<LeverPosting[]>(`https://${host}/v0/postings/${encodeURIComponent(s.site)}?mode=json`);
        if (!Array.isArray(data)) throw new SourceError(`Unexpected Lever response for ${s.site}`, true);
        for (const p of data) {
          const lists = (p.lists ?? []).map((l) => `${l.text}\n${htmlToText(l.content)}`).join("\n\n");
          const desc = [p.descriptionPlain ?? htmlToText(p.description ?? ""), lists, p.additionalPlain ?? ""].filter(Boolean).join("\n\n");
          const loc = p.categories?.location ?? null;
          const { city, country } = splitLocation(loc);
          const wt = p.workplaceType && p.workplaceType !== "unspecified" ? (p.workplaceType === "on-site" ? "onsite" : p.workplaceType) : null;
          postings.push(baseJob({
            externalId: `${s.site}:${p.id}`,
            sourceType: "lever",
            url: p.hostedUrl ?? null,
            title: p.text,
            companyName: s.companyName ?? s.site,
            locationText: loc,
            city,
            country,
            workModel: (wt as never) ?? inferWorkModel(loc, p.text),
            contractTypes: inferContractTypes(`${p.categories?.commitment ?? ""} ${desc}`),
            salaryMin: p.salaryRange?.min ?? null,
            salaryMax: p.salaryRange?.max ?? null,
            salaryCurrency: p.salaryRange?.currency ?? null,
            salaryPeriod: p.salaryRange?.interval ? INTERVAL[p.salaryRange.interval] ?? null : null,
            descriptionText: desc,
            publishedAt: safeDate(p.createdAt),
            raw: { site: s.site, team: p.categories?.team ?? null },
          }));
        }
      } catch (err) {
        if (err instanceof SourceError && !err.retryable) warnings.push(`site ${s.site}: ${err.message}`);
        else throw err;
      }
    }
    return { postings, complete: warnings.length === 0, warnings };
  },
};
