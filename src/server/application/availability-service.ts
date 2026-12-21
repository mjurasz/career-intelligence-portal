/**
 * Availability verification. Complete listings (Greenhouse, Lever) expire postings during sync.
 * For other sources CIP does not crawl individual ad pages; it uses the ad's own validThrough date
 * and marks long-unseen offers as "unknown" rather than claiming they expired.
 */
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { db, schema } from "@/server/infrastructure/db/client";

export const UNKNOWN_AFTER_DAYS = 30;

export async function verifyAvailability(userId: string, now = new Date()) {
  const expired = await db()
    .update(schema.jobs)
    .set({ availability: "expired", updatedAt: now })
    .where(and(eq(schema.jobs.userId, userId), lt(schema.jobs.expiresAt, now), inArray(schema.jobs.availability, ["active", "reposted", "unknown"])))
    .returning({ id: schema.jobs.id });
  const stale = await db()
    .update(schema.jobs)
    .set({ availability: "unknown", updatedAt: now })
    .where(and(eq(schema.jobs.userId, userId), eq(schema.jobs.availability, "active"), lt(schema.jobs.lastSeenAt, new Date(now.getTime() - UNKNOWN_AFTER_DAYS * 86400_000)), sql`${schema.jobs.expiresAt} is null`))
    .returning({ id: schema.jobs.id });
  return { expired: expired.length, unknown: stale.length };
}
