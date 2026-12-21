/**
 * Parser for job-alert e-mails (LinkedIn Jobs, Pracuj.pl, No Fluff Jobs, Bulldogjob, Just Join IT
 * and generic). Portals without a public API let users subscribe to alert e-mails; forwarding those
 * e-mails to a dedicated mailbox (read via IMAP) or uploading .eml files is a terms-compliant way to
 * bring their offers into CIP. Extraction is heuristic: link patterns identify the offer, anchor
 * text gives the title. The full description can be added later by pasting it on the job page.
 */
import * as cheerio from "cheerio";
import type { NormalizedJob } from "@/server/domain/types";
import { collapseWhitespace } from "@/server/domain/text";
import { baseJob, inferWorkModel } from "./normalize";

interface PortalPattern {
  source: string;
  re: RegExp;
  canonical: (m: RegExpMatchArray) => string;
}

export const PORTAL_PATTERNS: PortalPattern[] = [
  { source: "linkedin", re: /linkedin\.com\/(?:comm\/)?jobs\/view\/(?:[^/?#]*-)?(\d{6,})/i, canonical: (m) => `https://www.linkedin.com/jobs/view/${m[1]}/` },
  { source: "pracuj", re: /pracuj\.pl\/praca\/([^?#"'\s]*?),oferta,(\d+)/i, canonical: (m) => `https://www.pracuj.pl/praca/${m[1]},oferta,${m[2]}` },
  { source: "nofluffjobs", re: /nofluffjobs\.com\/(?:[a-z]{2}\/)?job\/([a-z0-9-]+)/i, canonical: (m) => `https://nofluffjobs.com/pl/job/${m[1]}` },
  { source: "bulldogjob", re: /bulldogjob\.pl\/companies\/jobs\/(\d+)(-[a-z0-9-]+)?/i, canonical: (m) => `https://bulldogjob.pl/companies/jobs/${m[1]}${m[2] ?? ""}` },
  { source: "justjoin", re: /justjoin\.it\/(?:job-offer|offers)\/([a-z0-9-]+)/i, canonical: (m) => `https://justjoin.it/job-offer/${m[1]}` },
];

const GENERIC_ANCHORS = /^(zobacz( ofert[eę])?|view( job)?|see (job|more)|aplikuj|apply( now)?|szczeg[oó]ły|more|wi[eę]cej|sprawd[zź]|open|details|kliknij|click here)$/i;

function externalIdFor(source: string, m: RegExpMatchArray): string {
  return `${source}:${source === "pracuj" ? m[2] : m[1]}`;
}

/** Tracking links often wrap the target URL in a query parameter – unwrap it. */
function unwrap(href: string): string {
  try {
    const u = new URL(href);
    for (const [, v] of u.searchParams) {
      if (/^https?:\/\//i.test(v)) return unwrap(v);
    }
  } catch {
    /* not an absolute URL */
  }
  return href;
}

export interface AlertEmail {
  subject?: string | null;
  from?: string | null;
  html?: string | null;
  text?: string | null;
  date?: Date | null;
}

export function parseAlertEmail(mail: AlertEmail): NormalizedJob[] {
  const found = new Map<string, NormalizedJob>();
  const consider = (href: string, anchorText: string, context: string) => {
    const target = unwrap(href);
    for (const p of PORTAL_PATTERNS) {
      const m = target.match(p.re);
      if (!m) continue;
      const id = externalIdFor(p.source, m);
      const title = collapseWhitespace(anchorText);
      const existing = found.get(id);
      const goodTitle = title.length >= 4 && title.length <= 140 && !GENERIC_ANCHORS.test(title) ? title : null;
      if (existing) {
        if (goodTitle && existing.title.startsWith("Offer from")) existing.title = goodTitle;
        return;
      }
      const ctx = collapseWhitespace(context).slice(0, 600);
      found.set(
        id,
        baseJob({
          externalId: id,
          sourceType: `email:${p.source}`,
          url: p.canonical(m),
          title: goodTitle ?? `Offer from ${p.source} (title in e-mail not recognised)`,
          descriptionText: ctx,
          workModel: inferWorkModel(ctx),
          publishedAt: mail.date ?? null,
          raw: { portal: p.source, emailSubject: mail.subject ?? null, partial: true },
        }),
      );
      return;
    }
  };

  if (mail.html) {
    const $ = cheerio.load(mail.html);
    $("a[href]").each((_, a) => {
      const el = $(a);
      const href = el.attr("href") ?? "";
      const container = el.closest("td, li, div, tr");
      consider(href, el.text(), container.text() || el.text());
    });
  }
  if (mail.text) {
    const urls = mail.text.match(/https?:\/\/[^\s<>"')]+/g) ?? [];
    for (const u of urls) {
      const idx = mail.text.indexOf(u);
      const before = mail.text.slice(Math.max(0, idx - 200), idx).split("\n").filter((l) => l.trim()).slice(-2).join(" ");
      consider(u, before.split("\n").pop() ?? "", before);
    }
  }
  return [...found.values()];
}
