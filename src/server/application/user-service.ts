/** Users, settings bootstrap and authentication. */
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/infrastructure/db/client";
import { DEFAULT_AI_SETTINGS } from "@/server/ai/settings";
import { DEFAULT_SEARCH_PREFERENCES, type AiSettings, type NotificationSettings } from "@/server/domain/types";

export async function createUser(email: string, password: string, displayName?: string | null) {
  if (password.length < 10) throw new Error("Password must have at least 10 characters");
  const passwordHash = await bcrypt.hash(password, 12);
  const [user] = await db()
    .insert(schema.users)
    .values({ email: email.toLowerCase().trim(), passwordHash, displayName: displayName ?? null })
    .returning();
  await ensureUserDefaults(user.id);
  return user;
}

export async function ensureUserDefaults(userId: string) {
  await db().insert(schema.userSettings).values({ userId, ai: DEFAULT_AI_SETTINGS, notifications: { email: null, highMatchEnabled: false, digest: "off" } }).onConflictDoNothing();
  await db().insert(schema.searchPreferences).values({ userId, data: DEFAULT_SEARCH_PREFERENCES }).onConflictDoNothing();
}

export async function verifyCredentials(email: string, password: string) {
  const user = await db().query.users.findFirst({ where: eq(schema.users.email, email.toLowerCase().trim()) });
  // Constant-ish time: always run bcrypt.
  const ok = await bcrypt.compare(password, user?.passwordHash ?? "$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv");
  return ok && user ? user : null;
}

export async function getUser(userId: string) {
  return db().query.users.findFirst({ where: eq(schema.users.id, userId) });
}

export async function getSettings(userId: string) {
  await ensureUserDefaults(userId);
  return (await db().query.userSettings.findFirst({ where: eq(schema.userSettings.userId, userId) }))!;
}

export async function updateAiSettings(userId: string, ai: AiSettings) {
  await db().update(schema.userSettings).set({ ai, updatedAt: new Date() }).where(eq(schema.userSettings.userId, userId));
}

export async function updateNotificationSettings(userId: string, notifications: NotificationSettings) {
  await db().update(schema.userSettings).set({ notifications, updatedAt: new Date() }).where(eq(schema.userSettings.userId, userId));
}

export async function updateUserProfile(userId: string, data: { displayName?: string | null; locale?: string }) {
  await db().update(schema.users).set({ ...data, updatedAt: new Date() }).where(eq(schema.users.id, userId));
}

export async function changePassword(userId: string, current: string, next: string) {
  const user = await getUser(userId);
  if (!user || !(await bcrypt.compare(current, user.passwordHash))) throw new Error("Current password is incorrect");
  if (next.length < 10) throw new Error("Password must have at least 10 characters");
  await db().update(schema.users).set({ passwordHash: await bcrypt.hash(next, 12), updatedAt: new Date() }).where(eq(schema.users.id, userId));
}
