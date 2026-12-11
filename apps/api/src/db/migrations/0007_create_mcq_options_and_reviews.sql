CREATE TABLE "mcq_options" (
	"question_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"body" text NOT NULL,
	"is_correct" boolean NOT NULL,
	CONSTRAINT "mcq_options_question_id_position_pk" PRIMARY KEY("question_id","position"),
	CONSTRAINT "mcq_options_position_check" CHECK ("mcq_options"."position" BETWEEN 1 AND 6)
);
--> statement-breakpoint
CREATE TABLE "question_reviews" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"question_id" uuid NOT NULL,
	"reviewer_id" uuid NOT NULL,
	"decision" text NOT NULL,
	"comment" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "question_reviews_decision_check" CHECK ("question_reviews"."decision" IN ('APPROVED','REJECTED','CHANGES_REQUESTED'))
);
--> statement-breakpoint
ALTER TABLE "mcq_options" ADD CONSTRAINT "mcq_options_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_reviews" ADD CONSTRAINT "question_reviews_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_reviews" ADD CONSTRAINT "question_reviews_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "question_reviews_question_idx" ON "question_reviews" USING btree ("question_id","created_at");