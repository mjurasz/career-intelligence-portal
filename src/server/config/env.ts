/** Centralised, validated runtime configuration. Never log the values of this object. */
import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1).default("postgres://cip:cip@localhost:5432/cip"),
  APP_URL: z.string().default("http://localhost:3000"),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters").default("dev-only-insecure-session-secret-change-me!!"),
  APP_ENCRYPTION_KEY: z
    .string()
    .regex(/^[A-Fa-f0-9]{64}$/, "APP_ENCRYPTION_KEY must be 64 hex chars (32 bytes)")
    .default("0000000000000000000000000000000000000000000000000000000000000000"),
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_PROVIDER: z.enum(["anthropic", "disabled"]).default("anthropic"),
  ADZUNA_APP_ID: z.string().optional(),
  ADZUNA_APP_KEY: z.string().optional(),
  SMTP_URL: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  SCHEDULER_TICK_SECONDS: z.coerce.number().int().min(10).default(60),
  /** Python interpreter with JobSpy installed (LinkedIn source). The Docker image sets it. */
  JOBSPY_PYTHON: z.string().default("python3"),
  /** linkedin-mcp-server (LinkedIn through the user's account). docker-compose.yml sets the URL. */
  LINKEDIN_MCP_URL: z.string().optional(),
  LINKEDIN_MCP_HTTP_TOKEN: z.string().optional(),
  HTTP_USER_AGENT: z.string().default("CareerIntelligencePortal/0.1 (+self-hosted personal job monitor)"),
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | null = null;

export function env(): Env {
  if (cached) return cached;
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const e = parsed.data;
  // Secrets are required at runtime, not while `next build` collects route metadata.
  if (e.NODE_ENV === "production" && process.env.NEXT_PHASE !== "phase-production-build") {
    if (e.SESSION_SECRET.startsWith("dev-only")) throw new Error("SESSION_SECRET must be set in production");
    if (/^0+$/.test(e.APP_ENCRYPTION_KEY)) throw new Error("APP_ENCRYPTION_KEY must be set in production");
  }
  cached = e;
  return e;
}

export function resetEnvCache() {
  cached = null;
}
