import { sql } from "drizzle-orm";
import { db, closeDb } from "@/server/infrastructure/db/client";
import { runMigrations } from "@/server/infrastructure/db/migrate";

if (!/_test|_e2e/.test(process.env.DATABASE_URL ?? "")) throw new Error("Refusing to reset a database whose name does not contain _test or _e2e");
await runMigrations();
await db().execute(sql`truncate users, ai_cache, system_events cascade`);
await closeDb();
