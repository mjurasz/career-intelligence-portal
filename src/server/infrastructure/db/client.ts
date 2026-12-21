import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";
import { env } from "@/server/config/env";

export type Db = NodePgDatabase<typeof schema>;

const globalForDb = globalThis as unknown as { __cipPool?: pg.Pool; __cipDb?: Db };

export function pool(): pg.Pool {
  if (!globalForDb.__cipPool) {
    globalForDb.__cipPool = new pg.Pool({ connectionString: env().DATABASE_URL, max: 10 });
  }
  return globalForDb.__cipPool;
}

export function db(): Db {
  if (!globalForDb.__cipDb) globalForDb.__cipDb = drizzle(pool(), { schema });
  return globalForDb.__cipDb;
}

export async function closeDb() {
  await globalForDb.__cipPool?.end();
  globalForDb.__cipPool = undefined;
  globalForDb.__cipDb = undefined;
}

export { schema };
