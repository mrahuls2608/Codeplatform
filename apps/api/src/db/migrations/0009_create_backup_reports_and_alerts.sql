CREATE TABLE "alerts" (
	"kind" text PRIMARY KEY NOT NULL,
	"message" text NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_sent_at" timestamp with time zone,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "backup_reports" (
	"kind" text PRIMARY KEY NOT NULL,
	"reported_at" timestamp with time zone NOT NULL,
	"value" integer,
	"detail" text,
	CONSTRAINT "backup_reports_kind_check" CHECK ("backup_reports"."kind" IN ('BASE','WAL','DISK'))
);
