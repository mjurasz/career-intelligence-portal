import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AnthropicProvider, extractJsonObject } from "@/server/ai/anthropic-provider";

const Schema = z.object({ name: z.string(), years: z.number().nullable() });
const req = { module: "profile" as never, promptId: "t", promptVersion: "1", model: "claude-opus-5-5", effort: "low" as const, maxTokens: 1000, system: "sys", userContent: "doc", schema: Schema };

function message(text: string) {
  return { id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5", content: [{ type: "text", text }], stop_reason: "end_turn", stop_details: null, usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } };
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
      return new Response(JSON.stringify(message('{"name":"Ada","years":null}')), { status: 200, headers: { "content-type": "application/json" } });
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
      return new Response(JSON.stringify(message('{"name":5}')), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    await expect(new AnthropicProvider("sk-test", { fetch: fetchImpl }).generateStructured({ ...req, schema: z.object({ name: z.string() }) })).rejects.toMatchObject({ code: "invalid_output" });
  });
});
