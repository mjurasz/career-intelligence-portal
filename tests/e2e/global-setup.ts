import { execFileSync } from "node:child_process";

export const E2E_USER = { email: "e2e-demo@example.com", password: "e2e-demo-password" };

/** Reset the e2e database and seed it with labelled DEMO DATA. */
export default function globalSetup() {
  const env = { ...process.env, DATABASE_URL: process.env.E2E_DATABASE_URL ?? "postgres://cip:cip@localhost:5432/cip_test", CIP_PASSWORD: E2E_USER.password };
  execFileSync("npx", ["tsx", "tests/e2e/reset-db.ts"], { env, stdio: "inherit" });
  execFileSync("npx", ["tsx", "scripts/seed-demo.ts", "--email", E2E_USER.email], { env, stdio: "inherit" });
}
