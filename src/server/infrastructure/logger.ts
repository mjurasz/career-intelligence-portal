/**
 * Structured logging. pino writes JSON to stdout; `recordEvent` additionally persists a sanitised
 * event for the System Logs page. Never pass CV/job text or secrets as context.
 */
import pino from "pino";
import { env } from "@/server/config/env";
import { redactObject, redactText } from "./redact";

export const logger = pino({
  level: env().LOG_LEVEL,
  redact: { paths: ["*.password", "*.apiKey", "*.token", "*.secret", "*.authorization", "*.app_key"], censor: "[redacted]" },
  base: { app: "cip" },
});

export type Level = "debug" | "info" | "warn" | "error";

export async function recordEvent(
  level: Level,
  component: string,
  event: string,
  message: string,
  context: Record<string, unknown> = {},
  userId?: string | null,
) {
  const safeContext = redactObject(context) as Record<string, unknown>;
  const safeMessage = redactText(message).slice(0, 1000);
  logger[level]({ component, event, ...safeContext }, safeMessage);
  try {
    const { db, schema } = await import("./db/client");
    await db().insert(schema.systemEvents).values({ level, component, event, message: safeMessage, context: safeContext, userId: userId ?? null });
  } catch {
    // Logging must never break the caller.
  }
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return redactText(err.message);
  return redactText(String(err));
}
