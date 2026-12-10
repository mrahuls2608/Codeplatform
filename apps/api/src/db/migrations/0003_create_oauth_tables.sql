CREATE TABLE "oauth_identities" (
	"provider" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "oauth_identities_provider_provider_id_pk" PRIMARY KEY("provider","provider_id"),
	CONSTRAINT "oauth_identities_provider_check" CHECK ("oauth_identities"."provider" IN ('GOOGLE','GITHUB'))
);
--> statement-breakpoint
CREATE TABLE "oauth_signups" (
	"token_hash" "bytea" NOT NULL,
	"provider" text NOT NULL,
	"provider_id" text NOT NULL,
	"email" text NOT NULL,
	"suggested_username" text,
	"return_to" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "oauth_signups_token_hash_pk" PRIMARY KEY("token_hash"),
	CONSTRAINT "oauth_signups_provider_check" CHECK ("oauth_signups"."provider" IN ('GOOGLE','GITHUB'))
);
--> statement-breakpoint
ALTER TABLE "oauth_identities" ADD CONSTRAINT "oauth_identities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "oauth_identities_user_provider_key" ON "oauth_identities" USING btree ("user_id","provider");