/**
 * Greenhouse Job Board API – public, documented, unauthenticated GET endpoint for company career
 * pages (https://developers.greenhouse.io/job-board). Use for direct company career sites.
 */
import { z } from "zod";
import { htmlToText } from "@/server/domain/text";
import type { JobSourceAdapter } from "../types";
import { SourceError } from "../types";
import { baseJob, inferContractTypes, inferWorkModel, safeDate, splitLocation } from "../normalize";

const Config = z.object({
  boards: z.array(z.object({ token: z.string().regex(/^[a-z0-9_-]+$/i), companyName: z.string().optional() })).min(1),
  locationFilter: z.array(z.string()).default([]),
});

interface GhJob {
  id: number;
  title: string;
  updated_at?: string;
  first_published?: string;
  absolute_url?: string;
  location?: { name?: string };
  content?: string;
  company_name?: string;
}

function decodeEntities(s: string) {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
}

export const greenhouseAdapter: JobSourceAdapter<z.infer<typeof Config>, Record<string, string>> = {
  type: "greenhouse",
  displayName: "Greenhouse company job boards",
  description: "Company career pages hosted on Greenhouse (board token from boards.greenhouse.io/<token>).",
  compliance: "Public, documented Job Board API intended for embedding company job listings; no authentication for GET.",
  configSchema: Config as never,
  secretsSchema: null,
  defaultIntervalMinutes: 720,
  scheduled: true,
  async fetch(ctx) {
    const postings = [];
    const warnings: string[] = [];
    for (const board of ctx.config.boards) {
      try {
        const data = await ctx.http.getJson<{ jobs?: GhJob[] }>(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board.token)}/jobs?content=true`);
        for (const j of data.jobs ?? []) {
          const loc = j.location?.name ?? null;
          if (ctx.config.locationFilter.length && !ctx.config.locationFilter.some((f) => (loc ?? "").toLowerCase().includes(f.toLowerCase()))) continue;
          const desc = htmlToText(decodeEntities(j.content ?? ""));
          const { city, country } = splitLocation(loc);
          postings.push(baseJob({
            externalId: `${board.token}:${j.id}`,
            sourceType: "greenhouse",
            url: j.absolute_url ?? null,
            title: j.title,
            companyName: board.companyName ?? j.company_name ?? board.token,
            locationText: loc,
            city,
            country,
            workModel: inferWorkModel(loc, j.title, desc.slice(0, 2000)),
            contractTypes: inferContractTypes(desc),
            descriptionText: desc,
            publishedAt: safeDate(j.first_published ?? j.updated_at),
            raw: { board: board.token },
          }));
        }
      } catch (err) {
        if (err instanceof SourceError && !err.retryable) warnings.push(`board ${board.token}: ${err.message}`);
        else throw err;
      }
    }
    return { postings, complete: warnings.length === 0, warnings };
  },
};
