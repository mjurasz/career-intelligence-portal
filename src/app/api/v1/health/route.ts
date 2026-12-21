import { sql } from "drizzle-orm";
import { db } from "@/server/infrastructure/db/client";
import { route } from "@/lib/api";
import { isAiConfigured } from "@/server/ai/gateway";

export const dynamic = "force-dynamic";
export const GET = route(async () => {
  await db().execute(sql`select 1`);
  return { ok: true, ai: isAiConfigured() };
}, { auth: false });
