ALTER TYPE "public"."job_status" ADD VALUE 'applied' BEFORE 'rejected';--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "applied_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "applied_cv_version_id" uuid;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "full_text_error" text;