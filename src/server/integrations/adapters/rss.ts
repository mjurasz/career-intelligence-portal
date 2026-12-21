/**
 * Generic RSS 2.0 / Atom adapter for job feeds published by job boards or company career sites.
 * Only feeds that the publisher offers for syndication should be configured.
 */
import { XMLParser } from "fast-xml-parser";
import { createHash } from "node:crypto";
import { z } from "zod";
import { htmlToText } from "@/server/domain/text";
import type { JobSourceAdapter } from "../types";
import { baseJob, inferContractTypes, inferWorkModel, safeDate } from "../normalize";

const Config = z.object({
  feeds: z.array(z.object({ url: z.string().url(), companyName: z.string().optional() })).min(1),
});

type Entry = Record<string, unknown>;
const asArray = <T>(v: T | T[] | undefined): T[] => (v == null ? [] : Array.isArray(v) ? v : [v]);
const text = (v: unknown): string => (typeof v === "string" ? v : v && typeof v === "object" && "#text" in (v as object) ? String((v as Record<string, unknown>)["#text"]) : "");

export function parseFeed(xml: string): { title: string; link: string | null; description: string; published: string | null; id: string | null; author: string | null }[] {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_", processEntities: true });
  const doc = parser.parse(xml) as Entry;
  const rssItems = asArray(((doc.rss as Entry)?.channel as Entry)?.item as Entry[]);
  if (rssItems.length) {
    return rssItems.map((i) => ({
      title: text(i.title),
      link: text(i.link) || null,
      description: text(i.description) || text(i["content:encoded"]),
      published: text(i.pubDate) || null,
      id: text(i.guid) || null,
      author: text(i.author) || text(i["dc:creator"]) || null,
    }));
  }
  const atomEntries = asArray((doc.feed as Entry)?.entry as Entry[]);
  return atomEntries.map((e) => {
    const links = asArray(e.link as Entry | Entry[]);
    const href = (links.find((l) => !l["@_rel"] || l["@_rel"] === "alternate")?.["@_href"] as string) ?? null;
    return {
      title: text(e.title),
      link: href,
      description: text(e.content) || text(e.summary),
      published: text(e.published) || text(e.updated) || null,
      id: text(e.id) || null,
      author: text((e.author as Entry)?.name) || null,
    };
  });
}

export const rssAdapter: JobSourceAdapter<z.infer<typeof Config>, Record<string, string>> = {
  type: "rss",
  displayName: "RSS / Atom job feeds",
  description: "Any job feed published for syndication (company career sites, job boards that offer RSS).",
  compliance: "Uses feeds the publisher explicitly offers for syndication. Configure only feeds you are allowed to read.",
  configSchema: Config as never,
  secretsSchema: null,
  defaultIntervalMinutes: 360,
  scheduled: true,
  async fetch(ctx) {
    const postings = [];
    for (const feed of ctx.config.feeds) {
      const r = await ctx.http.getText(feed.url, { Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml" });
      for (const item of parseFeed(r.text)) {
        if (!item.title) continue;
        const desc = htmlToText(item.description);
        const id = item.id ?? item.link ?? createHash("sha1").update(item.title + desc).digest("hex");
        postings.push(baseJob({
          externalId: `${new URL(feed.url).host}:${id}`.slice(0, 500),
          sourceType: "rss",
          url: item.link,
          title: htmlToText(item.title),
          companyName: feed.companyName ?? item.author ?? null,
          workModel: inferWorkModel(item.title, desc.slice(0, 1500)),
          contractTypes: inferContractTypes(desc),
          descriptionText: desc,
          publishedAt: safeDate(item.published),
          raw: { feed: feed.url },
        }));
      }
    }
    return { postings, complete: false, warnings: [] };
  },
};
