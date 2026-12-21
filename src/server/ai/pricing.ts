/**
 * USD prices per million tokens (Anthropic first-party API, verified 2026-11). Update when prices
 * change; used for cost accounting and budget enforcement. Cache writes (5 min TTL) cost 1.25×
 * input, cache reads 0.1× input unless listed explicitly.
 */
export interface ModelPrice {
  input: number;
  output: number;
  cacheRead?: number;
}

export const MODEL_PRICES: Record<string, ModelPrice> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2 },
  "claude-opus-5": { input: 5, output: 25 },
  "claude-sonnet-5": { input: 2, output: 10 },
};

export function costUsd(model: string, u: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number }): number {
  const p = MODEL_PRICES[model] ?? MODEL_PRICES["claude-opus-5-5"];
  const cacheRead = p.cacheRead ?? p.input * 0.1;
  const total = (u.inputTokens * p.input + u.outputTokens * p.output + u.cacheReadTokens * cacheRead + u.cacheWriteTokens * p.input * 1.25) / 1_000_000;
  return Math.round(total * 1_000_000) / 1_000_000;
}

/** Models that support the server-side refusal fallback parameter. */
export const MODELS_WITH_SERVER_FALLBACK = new Set(["claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2", "claude-fable-5-1", "claude-opus-5"]);
