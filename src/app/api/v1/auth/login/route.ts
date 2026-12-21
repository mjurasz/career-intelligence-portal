import { NextResponse } from "next/server";
import { z } from "zod";
import { body, route, HttpError } from "@/lib/api";
import { verifyCredentials } from "@/server/application/user-service";
import { createSessionToken, SESSION_COOKIE, sessionCookieOptions } from "@/server/infrastructure/session";
import { recordEvent } from "@/server/infrastructure/logger";

// Naive in-memory brute-force protection (single instance deployment).
const attempts = new Map<string, { n: number; until: number }>();

export const POST = route(async (req) => {
  const { email, password } = await body(req, z.object({ email: z.string().email(), password: z.string().min(1) }));
  const key = email.toLowerCase();
  const a = attempts.get(key);
  if (a && a.until > Date.now()) throw new HttpError(429, "Too many attempts. Try again in a few minutes.");
  const user = await verifyCredentials(email, password);
  if (!user) {
    const n = (a?.n ?? 0) + 1;
    attempts.set(key, { n, until: n >= 5 ? Date.now() + 5 * 60_000 : 0 });
    await recordEvent("warn", "auth", "auth.failed", "Failed login attempt", {});
    throw new HttpError(401, "Invalid e-mail or password");
  }
  attempts.delete(key);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await createSessionToken(user.id), sessionCookieOptions);
  return res;
}, { auth: false });
