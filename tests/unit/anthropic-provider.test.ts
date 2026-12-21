import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AnthropicProvider, extractJsonObject } from "@/server/ai/anthropic-provider";

const Schema = z.object({ name: z.string(), years: z.number().nullable() });
const req = { module: "profile" as never, promptId: "t", promptVersion: "1", model: "claude-opus-5-5", effort: "low" as const, maxTokens: 1000, system: "sys", userContent: "doc", schema: Schema };

/** A streamed (SSE) Messages API reply containing one text block. */
function sse(text: string, stopReason = "end_turn") {
  const ev = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  const body =
    ev("message_start", { message: { id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: null, stop_details: null, usage: { input_tokens: 10, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }) +
    ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } }) +
    ev("content_block_delta", { index: 0, delta: { type: "text_delta", text } }) +
    ev("content_block_stop", { index: 0 }) +
    ev("message_delta", { delta: { stop_reason: stopReason, stop_details: null }, usage: { output_tokens: 5 } }) +
    ev("message_stop", {});
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

describe("anthropic provider", () => {
  it("extracts JSON from fenced or prefixed text", () => {
    expect(extractJsonObject('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJsonObject('Here: {"a":{"b":2}}')).toEqual({ a: { b: 2 } });
  });

  it("falls back to unconstrained JSON when the grammar is too large, and remembers it", async () => {
    const bodies: Record<string, unknown>[] = [];
    const fetchImpl = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      bodies.push(body);
      if (body.output_config?.format) {
        return new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "The compiled grammar is too large, which would cause performance issues. Simplify your tool schemas or reduce the number of strict tools." } }), { status: 400, headers: { "content-type": "application/json" } });
      }
      return sse('{"name":"Ada","years":null}');
    }) as typeof fetch;
    const p = new AnthropicProvider("sk-test", { fetch: fetchImpl });
    const r1 = await p.generateStructured(req);
    expect(r1.data).toEqual({ name: "Ada", years: null });
    expect(bodies).toHaveLength(2);
    expect(JSON.stringify(bodies[1].system)).toContain("JSON Schema");
    await p.generateStructured(req);
    expect(bodies).toHaveLength(3); // second call skips the constrained attempt
    expect((bodies[2].output_config as Record<string, unknown>).format).toBeUndefined();
  });

  it("rejects fallback output that does not match the schema", async () => {
    const fetchImpl = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      if (body.output_config?.format) return new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "The compiled grammar is too large" } }), { status: 400, headers: { "content-type": "application/json" } });
      return sse('{"name":5}');
    }) as typeof fetch;
    await expect(new AnthropicProvider("sk-test", { fetch: fetchImpl }).generateStructured({ ...req, schema: z.object({ name: z.string() }) })).rejects.toMatchObject({ code: "invalid_output" });
  });

  it("retries once with a doubled max_tokens when the reply is truncated", async () => {
    const caps: number[] = [];
    const fetchImpl = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      caps.push(body.max_tokens);
      return caps.length === 1 ? sse('{"name":"A', "max_tokens") : sse('{"name":"Ada","years":3}');
    }) as typeof fetch;
    const r = await new AnthropicProvider("sk-test", { fetch: fetchImpl }).generateStructured({ ...req, maxTokens: 16000 });
    expect(r.data).toEqual({ name: "Ada", years: 3 });
    expect(caps).toEqual([16000, 32000]);
  });
});
