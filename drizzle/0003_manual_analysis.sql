ALTER TABLE "jobs" ADD COLUMN "analysis_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "auto_analyze" boolean DEFAULT false NOT NULL;