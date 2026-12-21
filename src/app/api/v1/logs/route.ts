import { desc, eq, or, isNull } from "drizzle-orm";
import { route } from "@/lib/api";
import { db, schema } from "@/server/infrastructure/db/client";

export const GET = route(async (_req, { userId }) =>
  db().select().from(schema.systemEvents).where(or(eq(schema.systemEvents.userId, userId), isNull(schema.systemEvents.userId))).orderBy(desc(schema.systemEvents.createdAt)).limit(300),
);
