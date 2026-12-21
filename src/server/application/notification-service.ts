/** Optional e-mail notifications (high-match offers, daily/weekly digest) via SMTP. */
import { and, desc, eq, gte } from "drizzle-orm";
import nodemailer from "nodemailer";
import { db, schema } from "@/server/infrastructure/db/client";
import { env } from "@/server/config/env";
import { errorMessage } from "@/server/infrastructure/logger";

function transport() {
  const url = env().SMTP_URL;
  return url ? nodemailer.createTransport(url) : null;
}

async function send(userId: string, kind: string, dedupeKey: string, subject: string, text: string, payload: Record<string, unknown>) {
  const settings = await db().query.userSettings.findFirst({ where: eq(schema.userSettings.userId, userId) });
  const to = settings?.notifications.email;
  const t = transport();
  if (!to || !t) return { sent: false, reason: "not configured" };
  const inserted = await db().insert(schema.notifications).values({ userId, kind, dedupeKey, payload }).onConflictDoNothing().returning();
  if (!inserted.length) return { sent: false, reason: "duplicate" };
  try {
    await t.sendMail({ from: env().SMTP_FROM ?? "cip@localhost", to, subject, text });
    await db().update(schema.notifications).set({ sentAt: new Date() }).where(eq(schema.notifications.id, inserted[0].id));
    return { sent: true };
  } catch (err) {
    await db().update(schema.notifications).set({ error: errorMessage(err) }).where(eq(schema.notifications.id, inserted[0].id));
    throw err;
  }
}

export async function notifyHighMatch(userId: string, jobId: string) {
  const settings = await db().query.userSettings.findFirst({ where: eq(schema.userSettings.userId, userId) });
  if (!settings?.notifications.highMatchEnabled) return { sent: false, reason: "disabled" };
  const job = await db().query.jobs.findFirst({ where: eq(schema.jobs.id, jobId) });
  if (!job) return { sent: false, reason: "missing" };
  const url = `${env().APP_URL}/jobs/${job.id}`;
  return send(userId, "high_match", `high:${jobId}`, `[CIP] ${job.overallScore}% – ${job.title} @ ${job.companyName ?? "?"}`, `New offer above your threshold.\n\n${job.title}\n${job.companyName ?? ""}\n${job.locationText ?? ""}\nScore: ${job.overallScore}%\n\n${url}`, { jobId });
}

export async function sendDigest(userId: string, period: "daily" | "weekly") {
  const since = new Date(Date.now() - (period === "daily" ? 1 : 7) * 86400_000);
  const jobs = await db().select().from(schema.jobs).where(and(eq(schema.jobs.userId, userId), gte(schema.jobs.detectedAt, since))).orderBy(desc(schema.jobs.overallScore)).limit(20);
  if (!jobs.length) return { sent: false, reason: "nothing new" };
  const lines = jobs.map((j) => `${j.overallScore != null ? `${j.overallScore}%` : "–"}  ${j.title} @ ${j.companyName ?? "?"}  ${env().APP_URL}/jobs/${j.id}`);
  const key = `digest:${period}:${new Date().toISOString().slice(0, period === "daily" ? 10 : 8)}`;
  return send(userId, "digest", key, `[CIP] ${period === "daily" ? "Daily" : "Weekly"} digest – ${jobs.length} offers`, `Offers detected since ${since.toISOString().slice(0, 10)} (this is a sample from your configured sources, not the whole market):\n\n${lines.join("\n")}`, { count: jobs.length });
}
