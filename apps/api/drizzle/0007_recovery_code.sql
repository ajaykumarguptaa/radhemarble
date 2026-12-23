ALTER TABLE "users" ADD COLUMN "recovery_hash" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "recovery_made_at" timestamp with time zone;