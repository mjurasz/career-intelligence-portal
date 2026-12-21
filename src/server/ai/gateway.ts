/**
 * AI gateway: the single entry point used by AI modules.
 * Adds response caching, budget enforcement, concurrency limiting and usage accounting around the
 * provider. Swapping vendors means implementing `AiProvider` only.
 */
import { and, eq, gte, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { db, schema } from "@/server/infrastructure/db/client";
import { env } from "@/server/config/env";
import { recordEvent } from "@/server/infrastructure/logger";
import type { AiModule, AiSettings } from "@/server/domain/types";
import { AnthropicProvider } from "./anthropic-provider";
import { costUsd } from "./pricing";
import { mergeAiSettings } from "./settings";
import { AiError, type AiProvider, type StructuredRequest, type StructuredResponse } from "./types";

let providerOverride: AiProvider | null = null;
let providerInstance: AiProvider | null = null;

/** Tests inject a fake provider here; production uses the configured vendor. */
export function setAiProvider(p: AiProvider | null) {
  providerOverride = p;
}

export function getProvider(): AiProvider {
  if (providerOverride) return providerOverride;
  if (env().AI_PROVIDER === "disabled") throw new AiError("AI provider disabled by configuration", "disabled", false);
  if (!providerInstance) providerInstance = new AnthropicProvider(env().ANTHROPIC_API_KEY);
  return providerInstance;
}

export function isAiConfigured(): boolean {
  return Boolean(providerOverride) || (env().AI_PROVIDER === "anthropic" && Boolean(env().ANTHROPIC_API_KEY));
}

// Simple in-process semaphore
let active = 0;
const waiters: (() => void)[] = [];
async function acquire(max: number) {
  if (active < max) {
    active++;
    return;
  }
  await new Promise<void>((resolve) => waiters.push(resolve));
  active++;
}
function release() {
  active--;
  waiters.shift()?.();
}

export async function loadAiSettings(userId: string): Promise<AiSettings> {
  const row = await db().query.userSettings.findFirst({ where: eq(schema.userSettings.userId, userId) });
  return mergeAiSettings(row?.ai);
}

export async function spendSince(userId: string, since: Date): Promise<number> {
  const [row] = await db()
    .select({ total: sql<number>`coalesce(sum(${schema.aiCalls.costUsd}), 0)` })
    .from(schema.aiCalls)
    .where(and(eq(schema.aiCalls.userId, userId), gte(schema.aiCalls.createdAt, since)));
  return Number(row?.total ?? 0);
}

function startOfDay(d = new Date()) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}
function startOfMonth(d = new Date()) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

export async function assertBudget(userId: string, settings: AiSettings) {
  if (!settings.enabled) throw new AiError("AI processing is disabled in settings", "disabled", false);
  const [day, month] = await Promise.all([spendSince(userId, startOfDay()), spendSince(userId, startOfMonth())]);
  if (day >= settings.dailyBudgetUsd) throw new AiError(`Daily AI budget of $${settings.dailyBudgetUsd} reached`, "budget_exceeded", false);
  if (month >= settings.monthlyBudgetUsd) throw new AiError(`Monthly AI budget of $${settings.monthlyBudgetUsd} reached`, "budget_exceeded", false);
}

export interface CallOptions {
  userId: string;
  /** Cache TTL in hours; 0 disables caching. */
  cacheTtlHours?: number;
}

export async function callStructured<T>(
  opts: CallOptions,
  build: (settings: AiSettings) => Omit<StructuredRequest<T>, "model" | "effort" | "maxTokens"> & { module: AiModule },
): Promise<StructuredResponse<T> & { cached: boolean }> {
  const settings = await loadAiSettings(opts.userId);
  const partial = build(settings);
  const moduleCfg = settings.modules[partial.module];
  const req: StructuredRequest<T> = { ...partial, model: moduleCfg.model, effort: moduleCfg.effort, maxTokens: moduleCfg.maxTokens };

  const cacheKey = createHash("sha256")
    .update([req.module, req.promptId, req.promptVersion, req.model, req.effort, req.system, req.cachedContext ?? "", req.userContent].join("\u0001"))
    .digest("hex");

  const ttl = opts.cacheTtlHours ?? 24 * 14;
  if (ttl > 0) {
    const hit = await db().query.aiCache.findFirst({ where: and(eq(schema.aiCache.key, cacheKey), gte(schema.aiCache.expiresAt, new Date())) });
    if (hit) {
      const parsed = req.schema.safeParse(hit.response);
      if (parsed.success) {
        await db().insert(schema.aiCalls).values({ userId: opts.userId, module: req.module, promptVersion: `${req.promptId}@${req.promptVersion}`, model: req.model, status: "cached" });
        return { data: parsed.data, model: req.model, latencyMs: 0, cached: true, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 } };
      }
    }
  }

  try {
    await assertBudget(opts.userId, settings);
  } catch (err) {
    await db().insert(schema.aiCalls).values({ userId: opts.userId, module: req.module, promptVersion: `${req.promptId}@${req.promptVersion}`, model: req.model, status: "budget_blocked", errorCode: (err as AiError).code });
    throw err;
  }

  await acquire(Math.max(1, settings.maxConcurrency));
  try {
    const provider = getProvider();
    const res = await provider.generateStructured(req);
    // Defence in depth: validate again with the full Zod schema (incl. constraints stripped for the API).
    const validated = req.schema.safeParse(res.data);
    if (!validated.success) throw new AiError("Model output failed validation", "invalid_output", true);
    const cost = costUsd(req.model, res.usage);
    await db().insert(schema.aiCalls).values({
      userId: opts.userId,
      module: req.module,
      promptVersion: `${req.promptId}@${req.promptVersion}`,
      model: res.model,
      inputTokens: res.usage.inputTokens,
      outputTokens: res.usage.outputTokens,
      cacheReadTokens: res.usage.cacheReadTokens,
      cacheWriteTokens: res.usage.cacheWriteTokens,
      costUsd: cost,
      latencyMs: res.latencyMs,
      status: "ok",
    });
    if (ttl > 0) {
      await db()
        .insert(schema.aiCache)
        .values({ key: cacheKey, module: req.module, response: validated.data as object, expiresAt: new Date(Date.now() + ttl * 3600_000) })
        .onConflictDoNothing();
    }
    return { ...res, data: validated.data, cached: false };
  } catch (err) {
    const code = err instanceof AiError ? err.code : "provider_error";
    await db().insert(schema.aiCalls).values({ userId: opts.userId, module: req.module, promptVersion: `${req.promptId}@${req.promptVersion}`, model: req.model, status: code === "refused" ? "refused" : "error", errorCode: code });
    await recordEvent("warn", "ai", "ai.call_failed", `${req.module} failed: ${code}`, { module: req.module, model: req.model, code }, opts.userId);
    throw err;
  } finally {
    release();
  }
}
