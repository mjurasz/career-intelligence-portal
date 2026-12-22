/**
 * Client for linkedin-mcp-server (https://github.com/stickerdaniel/linkedin-mcp-server), which reads
 * LinkedIn in a browser signed in to the user's own account.
 *
 * Only the two reading tools below can be called. The server also offers tools that write to the
 * account (messages, invitations, applications, dismissing jobs); this client has no way to reach them.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { SourceError } from "./types";

export interface McpReference { kind: string; url: string; text?: string; context?: string }
export interface McpResult {
  sections?: Record<string, string>;
  references?: Record<string, McpReference[]>;
  section_errors?: Record<string, { error_type?: string; error_message?: string }>;
  job_ids?: string[];
}

/** The server's published error codes (`_meta["linkedin.dev/error"].code`), plus "unreachable". */
export class LinkedinMcpError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = "LinkedinMcpError";
  }
}

export interface LinkedinMcp {
  searchJobs(input: { keywords: string; location?: string; datePosted: string; maxPages: number }): Promise<McpResult>;
  getJob(jobId: string): Promise<McpResult>;
  close(): Promise<void>;
}

const CALL_TIMEOUT_MS = 190_000; // the server ends a tool call after 180 s

export async function connectLinkedinMcp(url: string | undefined, token: string | undefined): Promise<LinkedinMcp> {
  if (!url || !token) throw new SourceError("LinkedIn (account) is not set up: add COMPOSE_PROFILES=linkedin and LINKEDIN_MCP_HTTP_TOKEN to .env, see docs/13-deployment.md § 13.5.", true);
  const client = new Client({ name: "career-intelligence-portal", version: "0.1.0" });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }), { timeout: 20_000 });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if ((err as { code?: unknown }).code === 401 || /\b401\b|unauthori/i.test(message)) throw new SourceError("linkedin-mcp-server rejected the token: LINKEDIN_MCP_HTTP_TOKEN must be the same for both containers; restart them after changing .env.", true);
    throw new SourceError(`linkedin-mcp-server is not running (${new URL(url).host}). Start it with "docker compose up -d".`, true);
  }

  async function call(name: "search_jobs" | "get_job_details", args: Record<string, unknown>): Promise<McpResult> {
    let r;
    try {
      r = await client.callTool({ name, arguments: args }, undefined, { timeout: CALL_TIMEOUT_MS });
    } catch (err) {
      throw new LinkedinMcpError(err instanceof Error ? err.message : String(err), "unreachable");
    }
    const text = (r.content as { type: string; text?: string }[] | undefined)?.find((c) => c.type === "text")?.text ?? "";
    if (r.isError) {
      const code = (r._meta?.["linkedin.dev/error"] as { code?: string } | undefined)?.code ?? "internal";
      throw new LinkedinMcpError(text.split("\n")[0].slice(0, 300) || "unknown error", code);
    }
    if (r.structuredContent) return r.structuredContent as McpResult;
    try {
      return JSON.parse(text) as McpResult;
    } catch {
      throw new LinkedinMcpError(`${name} returned an unexpected result`, "internal");
    }
  }

  return {
    searchJobs: (i) => call("search_jobs", { keywords: i.keywords, ...(i.location ? { location: i.location } : {}), date_posted: i.datePosted, max_pages: i.maxPages }),
    getJob: (jobId) => call("get_job_details", { job_id: jobId }),
    close: () => client.close(),
  };
}
