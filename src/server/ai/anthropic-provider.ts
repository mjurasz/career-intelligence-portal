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
import { z } from "zod";

/**
 * Schemas the API refused to compile into a constrained-decoding grammar ("compiled grammar is too
 * large"). For those, the request is sent without `format` and the JSON is validated with Zod here.
 */
const grammarTooLarge = new WeakSet<object>();
const isGrammarTooLarge = (err: unknown) => err instanceof Anthropic.BadRequestError && /grammar is too large|simplify your (tool )?schemas?/i.test(err.message);

/** Extracts the first JSON object from model text (tolerates ```json fences and leading prose). */
export function extractJsonObject(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = (fenced ? fenced[1] : text).trim();
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("No JSON object in model output");
  return JSON.parse(body.slice(start, end + 1));
}

export class AnthropicProvider implements AiProvider {
  readonly name = "anthropic";
  private client: Anthropic;

  constructor(apiKey: string | undefined, opts: { fetch?: typeof fetch } = {}) {
    if (!apiKey) throw new AiError("ANTHROPIC_API_KEY is not configured", "not_configured", false);
    this.client = new Anthropic({ apiKey, maxRetries: opts.fetch ? 0 : 2, timeout: 20 * 60 * 1000, ...(opts.fetch ? { fetch: opts.fetch } : {}) });
  }

  /** Upper bound for the automatic retry after a truncated reply. */
  static readonly MAX_RETRY_TOKENS = 64000;

  async generateStructured<T>(req: StructuredRequest<T>): Promise<StructuredResponse<T>> {
    try {
      return await this.attempt(req);
    } catch (err) {
      // Thinking shares the max_tokens budget with the answer; one retry with a larger cap.
      if (err instanceof AiError && err.code === "truncated" && req.maxTokens < AnthropicProvider.MAX_RETRY_TOKENS) {
        return await this.attempt({ ...req, maxTokens: Math.min(req.maxTokens * 2, AnthropicProvider.MAX_RETRY_TOKENS) });
      }
      throw err;
    }
  }

  private async attempt<T>(req: StructuredRequest<T>): Promise<StructuredResponse<T>> {
    const started = Date.now();
    const system: Anthropic.Beta.Messages.BetaTextBlockParam[] = [{ type: "text", text: req.system }];
    if (req.cachedContext) {
      system.push({ type: "text", text: req.cachedContext, cache_control: { type: "ephemeral" } });
    } else {
      system[0].cache_control = { type: "ephemeral" };
    }
    const useFallback = MODELS_WITH_SERVER_FALLBACK.has(req.model);

    const base = {
      model: req.model,
      max_tokens: req.maxTokens,
      messages: [{ role: "user" as const, content: req.userContent }],
      ...(useFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    };

    try {
      if (grammarTooLarge.has(req.schema)) return await this.generateUnconstrained(req, system, base, started);
      let response;
      try {
        response = await this.client.beta.messages.stream({ ...base, system, output_config: { effort: req.effort, format: betaZodOutputFormat(req.schema) } }).finalMessage();
      } catch (err) {
        if (!isGrammarTooLarge(err)) throw err;
        grammarTooLarge.add(req.schema);
        return await this.generateUnconstrained(req, system, base, started);
      }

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

  /** Same request without constrained decoding: the JSON Schema goes into the instructions, Zod validates the reply. */
  private async generateUnconstrained<T>(
    req: StructuredRequest<T>,
    system: Anthropic.Beta.Messages.BetaTextBlockParam[],
    base: { model: string; max_tokens: number; messages: { role: "user"; content: string }[]; betas?: string[]; fallbacks?: "default" },
    started: number,
  ): Promise<StructuredResponse<T>> {
    const jsonSchema = JSON.stringify(z.toJSONSchema(req.schema as z.ZodType, { io: "output", unrepresentable: "any" }));
    const instructions: Anthropic.Beta.Messages.BetaTextBlockParam = {
      type: "text",
      text: `Output format: reply with a single JSON object and nothing else (no prose, no code fences). It must validate against this JSON Schema; use null where a nullable value is unknown and [] for empty lists.\n${jsonSchema}`,
    };
    const response = await this.client.beta.messages.stream({ ...base, system: [system[0], instructions, ...system.slice(1)], output_config: { effort: req.effort } }).finalMessage();
    if (response.stop_reason === "refusal") throw new AiError(`Model declined the request (${response.stop_details?.category ?? "unspecified"})`, "refused", false);
    if (response.stop_reason === "max_tokens") throw new AiError("Model output was truncated (max_tokens reached)", "truncated", true);
    const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    let parsed: unknown;
    try {
      parsed = extractJsonObject(text);
    } catch {
      throw new AiError("Model output was not valid JSON", "invalid_output", true);
    }
    const result = req.schema.safeParse(parsed);
    if (!result.success) throw new AiError("Model output did not match the expected schema", "invalid_output", true);
    const u = response.usage;
    return {
      data: result.data,
      model: response.model,
      latencyMs: Date.now() - started,
      usage: { inputTokens: u.input_tokens ?? 0, outputTokens: u.output_tokens ?? 0, cacheReadTokens: u.cache_read_input_tokens ?? 0, cacheWriteTokens: u.cache_creation_input_tokens ?? 0 },
    };
  }
}
