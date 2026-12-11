CREATE TABLE "member_invites" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "member_invites_tokenHash_unique" UNIQUE("token_hash"),
	CONSTRAINT "member_invites_email_key" UNIQUE("workspace_id","email"),
	CONSTRAINT "member_invites_email_check" CHECK ("member_invites"."email" = lower("member_invites"."email")),
	CONSTRAINT "member_invites_role_check" CHECK ("member_invites"."role" IN ('RECRUITER','VIEWER'))
);
--> statement-breakpoint
CREATE TABLE "workspace_members" (
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	CONSTRAINT "workspace_members_workspace_id_user_id_pk" PRIMARY KEY("workspace_id","user_id"),
	CONSTRAINT "workspace_members_role_check" CHECK ("workspace_members"."role" IN ('RECRUITER','VIEWER'))
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"type" text NOT NULL,
	"name" text NOT NULL,
	"website" text,
	"domain" text,
	"domain_exception" boolean DEFAULT false NOT NULL,
	"status" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"owner_email" text NOT NULL,
	"free_events_used" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspaces_type_check" CHECK ("workspaces"."type" IN ('CONTEST','COMPANY')),
	CONSTRAINT "workspaces_status_check" CHECK ("workspaces"."status" IN ('PENDING','ACTIVE','SUSPENDED','CLOSED')),
	CONSTRAINT "workspaces_domain_lower_check" CHECK ("workspaces"."domain" = lower("workspaces"."domain")),
	CONSTRAINT "workspaces_free_check" CHECK ("workspaces"."free_events_used" BETWEEN 0 AND 3),
	CONSTRAINT "workspaces_company_domain_check" CHECK ("workspaces"."type" = 'CONTEST' OR "workspaces"."domain" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "member_invites" ADD CONSTRAINT "member_invites_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_members" ADD CONSTRAINT "workspace_members_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_members" ADD CONSTRAINT "workspace_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_domain_key" ON "workspaces" USING btree ("type","domain") WHERE "workspaces"."domain" IS NOT NULL AND NOT "workspaces"."domain_exception";--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_owner_key" ON "workspaces" USING btree ("type","owner_id") WHERE "workspaces"."status" <> 'CLOSED';