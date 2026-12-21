/** Route-handler helpers: authentication, CSRF origin check, validation and error mapping. */
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { ZodError, type z } from "zod";
import { SESSION_COOKIE, verifySessionToken } from "@/server/infrastructure/session";
import { AiError } from "@/server/ai/types";
import { SourceError } from "@/server/integrations/types";
import { errorMessage, logger } from "@/server/infrastructure/logger";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function currentUserId(): Promise<string | null> {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value);
}

export async function requireUserId(): Promise<string> {
  const id = await currentUserId();
  if (!id) throw new HttpError(401, "Not authenticated");
  return id;
}

async function assertSameOrigin(method: string) {
  if (method === "GET" || method === "HEAD") return;
  const h = await headers();
  const origin = h.get("origin");
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (origin && host && new URL(origin).host !== host) throw new HttpError(403, "Cross-origin request rejected");
}

type Ctx<P> = { params: Promise<P> };

export function route<P = Record<string, string>>(fn: (req: Request, ctx: { userId: string; params: P }) => Promise<unknown>, opts: { auth?: boolean } = {}) {
  return async (req: Request, ctx: Ctx<P>) => {
    try {
      await assertSameOrigin(req.method);
      const userId = opts.auth === false ? "" : await requireUserId();
      const params = (await ctx?.params) ?? ({} as P);
      const result = await fn(req, { userId, params });
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true });
    } catch (err) {
      return errorResponse(err);
    }
  };
}

export function errorResponse(err: unknown) {
  if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof ZodError) return NextResponse.json({ error: "Validation failed", issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, { status: 422 });
  if (err instanceof AiError) return NextResponse.json({ error: err.message, code: err.code }, { status: err.code === "budget_exceeded" || err.code === "not_configured" || err.code === "disabled" ? 409 : 502 });
  if (err instanceof SourceError) return NextResponse.json({ error: err.message }, { status: 422 });
  const msg = errorMessage(err);
  if (/not found/i.test(msg)) return NextResponse.json({ error: msg }, { status: 404 });
  if (err instanceof Error && /must|invalid|unsupported|expected|at least|upload|paste|exceeds|could not/i.test(msg)) return NextResponse.json({ error: msg }, { status: 400 });
  logger.error({ err: msg }, "unhandled API error");
  return NextResponse.json({ error: "Internal error" }, { status: 500 });
}

export async function body<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }
  return schema.parse(json);
}
