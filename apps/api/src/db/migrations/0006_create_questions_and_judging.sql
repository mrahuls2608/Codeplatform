CREATE TABLE "judge_jobs" (
	"submission_id" uuid PRIMARY KEY NOT NULL,
	"priority" smallint NOT NULL,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"judge_id" text,
	"lease_token" uuid,
	"lease_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "judges" (
	"id" text PRIMARY KEY NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"slots" smallint DEFAULT 1 NOT NULL,
	"last_seen_at" timestamp with time zone,
	CONSTRAINT "judges_tokenHash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "solves" (
	"user_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"solved_at" timestamp with time zone NOT NULL,
	"solved_on" date NOT NULL,
	CONSTRAINT "solves_user_id_question_id_pk" PRIMARY KEY("user_id","question_id")
);
--> statement-breakpoint
CREATE TABLE "submission_tests" (
	"submission_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"is_sample" boolean NOT NULL,
	"verdict" text NOT NULL,
	"time_ms" integer,
	"memory_kb" integer,
	"args" jsonb,
	"expected" jsonb,
	"returned" jsonb,
	"printed" text,
	"error_text" text,
	CONSTRAINT "submission_tests_submission_id_position_pk" PRIMARY KEY("submission_id","position"),
	CONSTRAINT "submission_tests_hidden_check" CHECK ("submission_tests"."is_sample" OR num_nonnulls("submission_tests"."args", "submission_tests"."expected", "submission_tests"."returned", "submission_tests"."printed", "submission_tests"."error_text") = 0)
);
--> statement-breakpoint
CREATE TABLE "submissions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"attempt_id" uuid,
	"purpose" text NOT NULL,
	"mode" text NOT NULL,
	"language" text NOT NULL,
	"code" text NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"status" text DEFAULT 'QUEUED' NOT NULL,
	"verdict" text,
	"tests_passed" smallint DEFAULT 0 NOT NULL,
	"tests_total" smallint NOT NULL,
	"time_ms" integer,
	"memory_kb" integer,
	"compile_output" text,
	"judge_note" text,
	"revision" integer NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"judged_at" timestamp with time zone,
	CONSTRAINT "submissions_idempotency_key" UNIQUE("user_id","idempotency_key"),
	CONSTRAINT "submissions_purpose_check" CHECK ("submissions"."purpose" IN ('PRACTICE','MOCK','CONTEST','HIRING','REFERENCE')),
	CONSTRAINT "submissions_mode_check" CHECK ("submissions"."mode" IN ('RUN','SUBMIT')),
	CONSTRAINT "submissions_language_check" CHECK ("submissions"."language" IN ('JAVASCRIPT','TYPESCRIPT','PYTHON','JAVA','C','CPP')),
	CONSTRAINT "submissions_code_size_check" CHECK (octet_length("submissions"."code") <= 65536),
	CONSTRAINT "submissions_status_check" CHECK ("submissions"."status" IN ('QUEUED','RUNNING','DONE')),
	CONSTRAINT "submissions_verdict_check" CHECK ("submissions"."verdict" IN ('ACCEPTED','WRONG_ANSWER','TIME_LIMIT','MEMORY_LIMIT','OUTPUT_LIMIT','RUNTIME_ERROR','COMPILE_ERROR','JUDGE_ERROR')),
	CONSTRAINT "submissions_done_check" CHECK (("submissions"."status" = 'DONE') = ("submissions"."verdict" IS NOT NULL)),
	CONSTRAINT "submissions_attempt_check" CHECK (("submissions"."purpose" IN ('PRACTICE','REFERENCE')) = ("submissions"."attempt_id" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "questions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid,
	"author_id" uuid NOT NULL,
	"type" text NOT NULL,
	"status" text NOT NULL,
	"slug" text,
	"title" text NOT NULL,
	"statement" text DEFAULT '' NOT NULL,
	"difficulty" text,
	"topics" text[] DEFAULT '{}' NOT NULL,
	"signature" jsonb,
	"compare" text DEFAULT 'EXACT' NOT NULL,
	"time_limit_ms" integer DEFAULT 2000 NOT NULL,
	"memory_limit_mb" integer DEFAULT 256 NOT NULL,
	"hints" text[] DEFAULT '{}' NOT NULL,
	"solution" text,
	"source" text,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "questions_slug_unique" UNIQUE("slug"),
	CONSTRAINT "questions_type_check" CHECK ("questions"."type" IN ('CODING','MCQ')),
	CONSTRAINT "questions_status_check" CHECK ("questions"."status" IN ('DRAFT','SUBMITTED','CHANGES_REQUESTED','REJECTED','PUBLISHED','ARCHIVED','PRIVATE')),
	CONSTRAINT "questions_difficulty_check" CHECK ("questions"."difficulty" IN ('EASY','MEDIUM','HARD')),
	CONSTRAINT "questions_compare_check" CHECK ("questions"."compare" IN ('EXACT','UNORDERED')),
	CONSTRAINT "questions_time_limit_check" CHECK ("questions"."time_limit_ms" BETWEEN 500 AND 10000),
	CONSTRAINT "questions_memory_limit_check" CHECK ("questions"."memory_limit_mb" BETWEEN 64 AND 512),
	CONSTRAINT "questions_workspace_private_check" CHECK ("questions"."workspace_id" IS NULL OR "questions"."status" = 'PRIVATE'),
	CONSTRAINT "questions_published_check" CHECK ("questions"."status" <> 'PUBLISHED' OR ("questions"."slug" IS NOT NULL AND "questions"."difficulty" IS NOT NULL)),
	CONSTRAINT "questions_coding_signature_check" CHECK ("questions"."type" <> 'CODING' OR "questions"."signature" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "tests" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"question_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"is_sample" boolean NOT NULL,
	"args" jsonb NOT NULL,
	"expected" jsonb NOT NULL,
	"explanation" text,
	CONSTRAINT "tests_question_position_key" UNIQUE("question_id","position") DEFERRABLE INITIALLY DEFERRED
);
--> statement-breakpoint
ALTER TABLE "judge_jobs" ADD CONSTRAINT "judge_jobs_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "judge_jobs" ADD CONSTRAINT "judge_jobs_judge_id_judges_id_fk" FOREIGN KEY ("judge_id") REFERENCES "public"."judges"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solves" ADD CONSTRAINT "solves_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solves" ADD CONSTRAINT "solves_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submission_tests" ADD CONSTRAINT "submission_tests_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tests" ADD CONSTRAINT "tests_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "judge_jobs_claim_idx" ON "judge_jobs" USING btree ("priority","created_at");--> statement-breakpoint
CREATE INDEX "solves_days_idx" ON "solves" USING btree ("user_id","solved_on" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "submissions_history_idx" ON "submissions" USING btree ("user_id","received_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "submissions_attempt_idx" ON "submissions" USING btree ("attempt_id","question_id","received_at") WHERE "submissions"."mode" = 'SUBMIT';--> statement-breakpoint
CREATE INDEX "submissions_question_idx" ON "submissions" USING btree ("question_id");--> statement-breakpoint
CREATE INDEX "submissions_old_runs_idx" ON "submissions" USING btree ("received_at") WHERE "submissions"."mode" = 'RUN';--> statement-breakpoint
CREATE INDEX "questions_published_idx" ON "questions" USING btree ("type","difficulty") WHERE "questions"."status" = 'PUBLISHED';--> statement-breakpoint
CREATE INDEX "questions_topics_idx" ON "questions" USING gin ("topics");