/** Integration layer port: every job source implements `JobSourceAdapter`. */
import type { z } from "zod";
import type { NormalizedJob } from "@/server/domain/types";
import type { HttpClient } from "./http";

export interface AdapterContext<C, S> {
  config: C;
  secrets: S | null;
  /** Search phrases from the Job Discovery Engine / preferences (for keyword-based sources). */
  queries: string[];
  /** Last successful run; adapters may use it for incremental fetching. */
  since: Date | null;
  http: HttpClient;
  /** External ids this user already has from this source type (lets scrapers skip re-fetching detail pages). */
  knownExternalIds?: ReadonlySet<string>;
  /** User-Agent the HTTP client sends (used for robots.txt matching). */
  userAgent?: string;
  log: (level: "info" | "warn", message: string, context?: Record<string, unknown>) => void;
}

export interface AdapterResult {
  postings: NormalizedJob[];
  /**
   * true when the result is the complete current listing of the source (e.g. a company job board).
   * Only complete listings are used to mark missing postings as expired.
   */
  complete: boolean;
  warnings: string[];
  /** Text of the first page that could not be read, shown on the Sources page so the user can report it. */
  unreadText?: string;
}

export interface JobSourceAdapter<C = Record<string, unknown>, S = Record<string, string>> {
  readonly type: string;
  /** `sourceType` of its postings when it differs from `type` (two ways to read the same portal). */
  readonly postingType?: string;
  readonly displayName: string;
  readonly description: string;
  /** How this integration obtains data and why it is permitted. Shown in the UI. */
  readonly compliance: string;
  readonly configSchema: z.ZodType<C>;
  readonly secretsSchema: z.ZodType<S> | null;
  readonly defaultIntervalMinutes: number;
  readonly scheduled: boolean;
  /** Keyword-based source: receives search phrases from preferences / career paths in `ctx.queries`. */
  readonly usesSearchQueries?: boolean;
  /** Takes minutes because of long pauses; fetched after the other sources. */
  readonly slow?: boolean;
  /** Opt-in, unofficial source (HTML scraping for personal testing). Shown with a warning in the UI. */
  readonly experimental?: boolean;
  fetch(ctx: AdapterContext<C, S>): Promise<AdapterResult>;
}

export class SourceError extends Error {
  constructor(
    message: string,
    public readonly retryable: boolean,
  ) {
    super(message);
    this.name = "SourceError";
  }
}
