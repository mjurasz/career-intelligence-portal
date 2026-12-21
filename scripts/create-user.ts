/**
 * Create the (single) CIP user account.
 *   npm run user:create -- --email you@example.com [--name "Your Name"]
 * The password is read from CIP_PASSWORD or prompted on the terminal (never passed as an argument,
 * so it does not end up in shell history).
 */
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { createUser } from "@/server/application/user-service";
import { runMigrations } from "@/server/infrastructure/db/migrate";
import { closeDb } from "@/server/infrastructure/db/client";

async function main() {
  const { values } = parseArgs({ options: { email: { type: "string" }, name: { type: "string" } } });
  if (!values.email) throw new Error("Usage: npm run user:create -- --email you@example.com [--name \"Name\"]");
  let password = process.env.CIP_PASSWORD;
  if (!password) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    password = await rl.question("Password (min. 10 characters): ");
    rl.close();
  }
  await runMigrations();
  const user = await createUser(values.email, password, values.name ?? null);
  console.log(`User created: ${user.email}`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
