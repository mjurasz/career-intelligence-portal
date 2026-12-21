/**
 * IMAP mailbox adapter for job-alert e-mails. Recommended setup: a dedicated folder/label (e.g.
 * Gmail label "job-alerts") filled by filters for LinkedIn, Pracuj.pl, No Fluff Jobs and Bulldogjob
 * alerts, and an app password. Messages are read-only (not deleted or marked).
 */
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { z } from "zod";
import type { JobSourceAdapter } from "../types";
import { SourceError } from "../types";
import { parseAlertEmail } from "../email-alerts";

const Config = z.object({
  host: z.string().min(1),
  port: z.number().int().default(993),
  secure: z.boolean().default(true),
  mailbox: z.string().default("INBOX"),
  sinceDays: z.number().int().min(1).max(60).default(7),
  fromFilter: z.array(z.string()).default(["linkedin.com", "pracuj.pl", "nofluffjobs.com", "bulldogjob.pl", "justjoin.it"]),
  maxMessages: z.number().int().min(1).max(500).default(100),
});
const Secrets = z.object({ user: z.string().min(1), password: z.string().min(1) });

export const imapAlertsAdapter: JobSourceAdapter<z.infer<typeof Config>, z.infer<typeof Secrets>> = {
  type: "imap_alerts",
  displayName: "E-mail job alerts (IMAP)",
  description: "Reads job-alert e-mails from LinkedIn Jobs, Pracuj.pl, No Fluff Jobs, Bulldogjob and Just Join IT in your mailbox.",
  compliance: "Portals without a public API send alert e-mails you subscribed to. CIP reads your own mailbox (read-only) – no scraping of the portals.",
  configSchema: Config as never,
  secretsSchema: Secrets,
  defaultIntervalMinutes: 60,
  scheduled: true,
  async fetch(ctx) {
    if (!ctx.secrets) throw new SourceError("IMAP credentials not configured", false);
    const client = new ImapFlow({ host: ctx.config.host, port: ctx.config.port, secure: ctx.config.secure, auth: { user: ctx.secrets.user, pass: ctx.secrets.password }, logger: false });
    const since = ctx.since && ctx.since.getTime() > Date.now() - ctx.config.sinceDays * 86400_000 ? new Date(ctx.since.getTime() - 3600_000) : new Date(Date.now() - ctx.config.sinceDays * 86400_000);
    const postings = [];
    try {
      await client.connect();
    } catch (err) {
      throw new SourceError(`IMAP connection failed: ${err instanceof Error ? err.message : String(err)}`, !/auth/i.test(String(err)));
    }
    try {
      const lock = await client.getMailboxLock(ctx.config.mailbox, { readOnly: true });
      try {
        const uids = (await client.search({ since }, { uid: true })) || [];
        const recent = uids.slice(-ctx.config.maxMessages);
        if (recent.length) {
          for await (const msg of client.fetch(recent, { source: true, envelope: true }, { uid: true })) {
            const from = msg.envelope?.from?.map((f) => f.address ?? "").join(",") ?? "";
            if (ctx.config.fromFilter.length && !ctx.config.fromFilter.some((f) => from.toLowerCase().includes(f.toLowerCase()))) continue;
            if (!msg.source) continue;
            const parsed = await simpleParser(msg.source);
            postings.push(...parseAlertEmail({ subject: parsed.subject, from, html: typeof parsed.html === "string" ? parsed.html : null, text: parsed.text ?? null, date: parsed.date ?? null }));
          }
        }
      } finally {
        lock.release();
      }
    } finally {
      await client.logout().catch(() => undefined);
    }
    return { postings, complete: false, warnings: [] };
  },
};
