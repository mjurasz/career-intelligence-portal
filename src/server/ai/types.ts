import type { z } from "zod";
import type { AiModule } from "@/server/domain/types";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface StructuredRequest<T> {
  module: AiModule;
  promptId: string;
  promptVersion: string;
  model: string;
  effort: Effort;
  maxTokens: number;
  /** Stable instructions (cacheable). Must not contain per-request data. */
  system: string;
  /** Large, slowly changing context such as the career profile (cacheable, placed after system). */
  cachedContext?: string;
  /** Per-request content. Untrusted documents must be wrapped with `wrapUntrusted`. */
  userContent: string;
  schema: z.ZodType<T>;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface StructuredResponse<T> {
  data: T;
  usage: Usage;
  model: string;
  latencyMs: number;
}

/** Port implemented by each LLM vendor adapter. Business logic depends only on this interface. */
export interface AiProvider {
  readonly name: string;
  generateStructured<T>(req: StructuredRequest<T>): Promise<StructuredResponse<T>>;
}

export class AiError extends Error {
  constructor(
    message: string,
    public readonly code: "not_configured" | "refused" | "truncated" | "invalid_output" | "rate_limited" | "auth" | "budget_exceeded" | "disabled" | "provider_error",
    public readonly retryable: boolean,
  ) {
    super(message);
    this.name = "AiError";
  }
}
