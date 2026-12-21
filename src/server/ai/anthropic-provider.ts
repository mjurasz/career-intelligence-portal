/**
 * Anthropic (Claude) implementation of the AiProvider port.
 *
 * - Structured outputs via `output_config.format` (Zod schema → validated `parsed_output`).
 * - Prompt caching: system instructions + career profile are sent as cacheable system blocks,
 *   the per-request job/CV content goes last.
 * - Server-side refusal fallback enabled for models that support it.
 * - Thinking is adaptive (always on for Opus 5.5); depth is controlled with `effort`.
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AiError, type AiProvider, type StructuredRequest, type StructuredResponse } from "./types";
import { MODELS_WITH_SERVER_FALLBACK } from "./pricing";

export class AnthropicProvider implements AiProvider {
  readonly name = "anthropic";
  private client: Anthropic;

  constructor(apiKey: string | undefined) {
    if (!apiKey) throw new AiError("ANTHROPIC_API_KEY is not configured", "not_configured", false);
    this.client = new Anthropic({ apiKey, maxRetries: 2, timeout: 5 * 60 * 1000 });
  }

  async generateStructured<T>(req: StructuredRequest<T>): Promise<StructuredResponse<T>> {
    const started = Date.now();
    const system: Anthropic.Beta.Messages.BetaTextBlockParam[] = [{ type: "text", text: req.system }];
    if (req.cachedContext) {
      system.push({ type: "text", text: req.cachedContext, cache_control: { type: "ephemeral" } });
    } else {
      system[0].cache_control = { type: "ephemeral" };
    }
    const useFallback = MODELS_WITH_SERVER_FALLBACK.has(req.model);

    try {
      const response = await this.client.beta.messages.parse({
        model: req.model,
        max_tokens: req.maxTokens,
        system,
        messages: [{ role: "user", content: req.userContent }],
        output_config: { effort: req.effort, format: betaZodOutputFormat(req.schema) },
        ...(useFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      });

      if (response.stop_reason === "refusal") {
        throw new AiError(`Model declined the request (${response.stop_details?.category ?? "unspecified"})`, "refused", false);
      }
      if (response.stop_reason === "max_tokens") {
        throw new AiError("Model output was truncated (max_tokens reached)", "truncated", true);
      }
      if (response.parsed_output == null) {
        throw new AiError("Model output did not match the expected schema", "invalid_output", true);
      }
      const u = response.usage;
      return {
        data: response.parsed_output as T,
        model: response.model,
        latencyMs: Date.now() - started,
        usage: {
          inputTokens: u.input_tokens ?? 0,
          outputTokens: u.output_tokens ?? 0,
          cacheReadTokens: u.cache_read_input_tokens ?? 0,
          cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
        },
      };
    } catch (err) {
      if (err instanceof AiError) throw err;
      if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
        throw new AiError("Anthropic API key rejected", "auth", false);
      }
      if (err instanceof Anthropic.RateLimitError) throw new AiError("Anthropic rate limit reached", "rate_limited", true);
      if (err instanceof Anthropic.BadRequestError) throw new AiError(`Anthropic rejected the request: ${err.message}`, "provider_error", false);
      if (err instanceof Anthropic.APIError) throw new AiError(`Anthropic API error ${err.status ?? ""}`.trim(), "provider_error", true);
      if (err instanceof Error && /parse|schema|JSON/i.test(err.message)) throw new AiError("Model output could not be parsed", "invalid_output", true);
      throw new AiError(err instanceof Error ? err.message : "Unknown AI provider error", "provider_error", true);
    }
  }
}
