ALTER TABLE "sessions" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
-- Sessions from before this column: assume the oldest sign-in time, so none counts as a recent sign-in.
UPDATE "sessions" SET "created_at" = "expires_at" - interval '14 days';
