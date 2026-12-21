/** Applies SQL migrations from ./drizzle. Run with `npm run db:migrate`. */
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { closeDb, db } from "./client";

export async function runMigrations() {
  await migrate(db(), { migrationsFolder: "./drizzle" });
}

if (process.argv[1]?.endsWith("migrate.ts")) {
  runMigrations()
    .then(() => {
      console.log("migrations applied");
      return closeDb();
    })
    .catch((err) => {
      console.error("migration failed", err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
