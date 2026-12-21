/**
 * User-initiated import of a single job ad by URL. Respects robots.txt and a policy block-list
 * (e.g. LinkedIn requires login and forbids automated access). Extracts schema.org `JobPosting`
 * JSON-LD when present (many job boards publish it for search engines), otherwise readable text.
 * When fetching is not allowed, the UI asks the user to paste the ad text instead.
 */
import * as cheerio from "cheerio";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { NormalizedJob } from "@/server/domain/types";
import { htmlToText } from "@/server/domain/text";
import type { HttpClient } from "./http";
import { baseJob, inferContractTypes, inferWorkModel, safeDate } from "./normalize";
import { isAllowedByRobots, isPolicyBlocked } from "./robots";
import { parsePracujOffer } from "./adapters/pracuj";
import { parseNfjOffer } from "./adapters/nofluffjobs";
import { SourceError } from "./types";
import { createHash } from "node:crypto";

type Json = Record<string, unknown>;

function findJobPosting(node: unknown): Json | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const r = findJobPosting(n);
      if (r) return r;
    }
    return null;
  }
  const o = node as Json;
  const t = o["@type"];
  if (t === "JobPosting" || (Array.isArray(t) && t.includes("JobPosting"))) return o;
  if (o["@graph"]) return findJobPosting(o["@graph"]);
  return null;
}

export function extractJobFromHtml(html: string, url: string): NormalizedJob {
  const $ = cheerio.load(html);
  let posting: Json | null = null;
  $('script[type="application/ld+json"]').each((_, el) => {
    if (posting) return;
    try {
      posting = findJobPosting(JSON.parse($(el).contents().text()));
    } catch {
      /* ignore malformed JSON-LD */
    }
  });
  const externalId = `url:${createHash("sha1").update(url).digest("hex").slice(0, 16)}`;
  if (posting) {
    const p = posting as Json;
    const org = (p.hiringOrganization ?? {}) as Json;
    const locs = ([] as Json[]).concat((p.jobLocation as Json | Json[]) ?? []);
    const addr = (locs[0]?.address ?? {}) as Json;
    const salary = (p.baseSalary ?? {}) as Json;
    const sv = (salary.value ?? {}) as Json;
    const unit = String(sv.unitText ?? "").toLowerCase();
    const description = htmlToText(String(p.description ?? ""));
    const remote = String(p.jobLocationType ?? "").toUpperCase() === "TELECOMMUTE";
    return baseJob({
      externalId,
      sourceType: "url",
      url,
      title: htmlToText(String(p.title ?? $("title").text() ?? "Untitled")),
      companyName: org.name ? String(org.name) : null,
      companyLogoUrl: typeof org.logo === "string" ? org.logo : null,
      locationText: [addr.addressLocality, addr.addressCountry].filter(Boolean).map(String).join(", ") || null,
      city: addr.addressLocality ? String(addr.addressLocality) : null,
      country: typeof addr.addressCountry === "string" ? addr.addressCountry : null,
      workModel: remote ? "remote" : inferWorkModel(description.slice(0, 3000)),
      contractTypes: inferContractTypes(`${p.employmentType ?? ""} ${description}`),
      salaryMin: sv.minValue != null ? Number(sv.minValue) : sv.value != null ? Number(sv.value) : null,
      salaryMax: sv.maxValue != null ? Number(sv.maxValue) : null,
      salaryCurrency: salary.currency ? String(salary.currency) : null,
      salaryPeriod: unit.startsWith("year") ? "year" : unit.startsWith("hour") ? "hour" : unit.startsWith("day") ? "day" : unit ? "month" : null,
      descriptionText: description,
      publishedAt: safeDate(p.datePosted),
      expiresAt: safeDate(p.validThrough),
      raw: { jsonLd: true },
    });
  }
  $("script, style, nav, header, footer, noscript").remove();
  const text = htmlToText($("main").html() ?? $("body").html() ?? "");
  return baseJob({
    externalId,
    sourceType: "url",
    url,
    title: htmlToText($("h1").first().text() || $("title").text() || "Untitled offer"),
    workModel: inferWorkModel(text.slice(0, 3000)),
    contractTypes: inferContractTypes(text),
    descriptionText: text.slice(0, 30_000),
    raw: { jsonLd: false },
  });
}

/** SSRF guard: true for loopback, private, link-local, CGNAT and unique-local addresses. */
export function isPrivateAddress(ip: string): boolean {
  const v = ip.replace(/^\[|\]$/g, "").toLowerCase();
  if (v.startsWith("::ffff:")) return isPrivateAddress(v.slice(7));
  if (isIP(v) === 4) {
    const [a, b] = v.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (isIP(v) === 6) return v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
  return false;
}

async function resolvesToPrivateAddress(hostname: string): Promise<boolean> {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) return true;
  if (isIP(host)) return isPrivateAddress(host);
  try {
    const addrs = await lookup(host, { all: true });
    return addrs.some((a) => isPrivateAddress(a.address));
  } catch {
    return false; // unresolvable hosts fail later in the fetch
  }
}

export async function importJobFromUrl(http: HttpClient, url: string, userAgent: string): Promise<NormalizedJob> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new SourceError("Invalid URL", false);
  }
  if (!/^https?:$/.test(parsed.protocol)) throw new SourceError("Only http(s) URLs are supported", false);
  if (await resolvesToPrivateAddress(parsed.hostname)) throw new SourceError("Private network addresses are not allowed", false);
  if (isPolicyBlocked(url)) throw new SourceError("This site does not permit automated access. Open the offer in your browser and paste its text instead.", false);
  if (!(await isAllowedByRobots(http, url, userAgent))) throw new SourceError("robots.txt of this site disallows automated access to this page. Paste the offer text instead.", false);
  const r = await http.getText(url, { Accept: "text/html,application/xhtml+xml" });
  if (/captcha|cf-challenge|are you a robot|nie wspieramy twojej przeglądarki/i.test(r.text.slice(0, 20000)) && !/JobPosting/.test(r.text)) {
    throw new SourceError("The site returned a browser check page. CIP never bypasses such checks – paste the offer text instead.", false);
  }
  // Portal-specific parsers give the full description where JSON-LD is incomplete (Pracuj.pl ships description: null).
  const host = parsed.hostname.toLowerCase();
  const special = /(^|\.)pracuj\.pl$/.test(host) ? parsePracujOffer(r.text, url) : /(^|\.)nofluffjobs\.com$/.test(host) ? parseNfjOffer(r.text, url) : null;
  if (special?.descriptionText) {
    const generic = extractJobFromHtml(r.text, url);
    return { ...special, externalId: generic.externalId, sourceType: "url" };
  }
  return extractJobFromHtml(r.text, url);
}
