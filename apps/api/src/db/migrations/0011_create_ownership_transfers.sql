CREATE TABLE "ownership_transfers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"from_user_id" uuid NOT NULL,
	"to_email" text NOT NULL,
	"to_user_id" uuid,
	"started_by_admin" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"owner_confirmed_at" timestamp with time zone,
	"accepted_at" timestamp with time zone,
	"not_before" timestamp with time zone,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"reason" text,
	"confirm_token_hash" "bytea",
	"accept_token_hash" "bytea",
	"object_token_hash" "bytea",
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ownership_transfers_confirmTokenHash_unique" UNIQUE("confirm_token_hash"),
	CONSTRAINT "ownership_transfers_acceptTokenHash_unique" UNIQUE("accept_token_hash"),
	CONSTRAINT "ownership_transfers_objectTokenHash_unique" UNIQUE("object_token_hash"),
	CONSTRAINT "ownership_transfers_email_check" CHECK ("ownership_transfers"."to_email" = lower("ownership_transfers"."to_email")),
	CONSTRAINT "ownership_transfers_status_check" CHECK ("ownership_transfers"."status" IN ('OPEN','APPROVED','REJECTED','CANCELLED','EXPIRED')),
	CONSTRAINT "ownership_transfers_admin_check" CHECK (NOT "ownership_transfers"."started_by_admin" OR "ownership_transfers"."not_before" IS NOT NULL),
	CONSTRAINT "ownership_transfers_approved_check" CHECK ("ownership_transfers"."status" <> 'APPROVED' OR ("ownership_transfers"."accepted_at" IS NOT NULL AND "ownership_transfers"."to_user_id" IS NOT NULL AND "ownership_transfers"."decided_by" IS NOT NULL AND ("ownership_transfers"."owner_confirmed_at" IS NOT NULL OR "ownership_transfers"."started_by_admin")))
);
--> statement-breakpoint
ALTER TABLE "ownership_transfers" ADD CONSTRAINT "ownership_transfers_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ownership_transfers" ADD CONSTRAINT "ownership_transfers_from_user_id_users_id_fk" FOREIGN KEY ("from_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ownership_transfers" ADD CONSTRAINT "ownership_transfers_to_user_id_users_id_fk" FOREIGN KEY ("to_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ownership_transfers" ADD CONSTRAINT "ownership_transfers_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ownership_transfers_open_key" ON "ownership_transfers" USING btree ("workspace_id") WHERE "ownership_transfers"."status" = 'OPEN';