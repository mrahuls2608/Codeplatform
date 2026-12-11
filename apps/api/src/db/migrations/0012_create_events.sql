CREATE TABLE "event_questions" (
	"event_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"points" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "event_questions_event_id_question_id_pk" PRIMARY KEY("event_id","question_id"),
	CONSTRAINT "event_questions_position_key" UNIQUE("event_id","position"),
	CONSTRAINT "event_questions_points_check" CHECK ("event_questions"."points" > 0)
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"kind" text NOT NULL,
	"workspace_id" uuid,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"scoring" text,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"duration_minutes" smallint,
	"max_people" integer,
	"max_questions" smallint,
	"used_free_event" boolean DEFAULT false NOT NULL,
	"price_snapshot" jsonb,
	"ratings_applied_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "events_slug_unique" UNIQUE("slug"),
	CONSTRAINT "events_kind_check" CHECK ("events"."kind" IN ('CLUB','WEEKLY','HIRING')),
	CONSTRAINT "events_status_check" CHECK ("events"."status" IN ('DRAFT','AWAITING_PAYMENT','PUBLISHED','CANCELLED')),
	CONSTRAINT "events_scoring_check" CHECK ("events"."scoring" IN ('POINTS','PENALTY')),
	CONSTRAINT "events_max_people_check" CHECK ("events"."max_people" > 0),
	CONSTRAINT "events_max_questions_check" CHECK ("events"."max_questions" > 0),
	CONSTRAINT "events_times_check" CHECK ("events"."ends_at" > "events"."starts_at"),
	CONSTRAINT "events_weekly_check" CHECK (("events"."kind" = 'WEEKLY') = ("events"."workspace_id" IS NULL)),
	CONSTRAINT "events_hiring_duration_check" CHECK (("events"."kind" = 'HIRING') = ("events"."duration_minutes" IS NOT NULL)),
	CONSTRAINT "events_hiring_scoring_check" CHECK (("events"."kind" = 'HIRING') = ("events"."scoring" IS NULL)),
	CONSTRAINT "events_limits_check" CHECK ("events"."kind" = 'WEEKLY' OR ("events"."max_people" IS NOT NULL AND "events"."max_questions" IS NOT NULL)),
	CONSTRAINT "events_ratings_check" CHECK ("events"."kind" = 'WEEKLY' OR "events"."ratings_applied_at" IS NULL)
);
--> statement-breakpoint
CREATE TABLE "prices" (
	"workspace_type" text PRIMARY KEY NOT NULL,
	"base_paise" integer NOT NULL,
	"extra_question_paise" integer NOT NULL,
	"extra_person_paise" integer NOT NULL,
	CONSTRAINT "prices_type_check" CHECK ("prices"."workspace_type" IN ('CONTEST','COMPANY')),
	CONSTRAINT "prices_amounts_check" CHECK ("prices"."base_paise" >= 0 AND "prices"."extra_question_paise" >= 0 AND "prices"."extra_person_paise" >= 0)
);
--> statement-breakpoint
ALTER TABLE "event_questions" ADD CONSTRAINT "event_questions_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_questions" ADD CONSTRAINT "event_questions_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "events_public_idx" ON "events" USING btree ("starts_at" DESC NULLS LAST) WHERE "events"."status" = 'PUBLISHED' AND "events"."kind" <> 'HIRING';--> statement-breakpoint
CREATE INDEX "events_workspace_idx" ON "events" USING btree ("workspace_id","created_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;