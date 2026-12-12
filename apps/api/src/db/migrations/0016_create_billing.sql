CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'CREATED' NOT NULL,
	"max_questions" smallint NOT NULL,
	"max_people" integer NOT NULL,
	"lines" jsonb NOT NULL,
	"amount_paise" integer NOT NULL,
	"provider_order_id" text,
	"provider_payment_id" text,
	"applied" boolean,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"paid_at" timestamp with time zone,
	"refunded_at" timestamp with time zone,
	CONSTRAINT "orders_providerOrderId_unique" UNIQUE("provider_order_id"),
	CONSTRAINT "orders_providerPaymentId_unique" UNIQUE("provider_payment_id"),
	CONSTRAINT "orders_kind_check" CHECK ("orders"."kind" IN ('PUBLISH','MORE_PLACES')),
	CONSTRAINT "orders_status_check" CHECK ("orders"."status" IN ('CREATED','PAID','EXPIRED','REFUNDED')),
	CONSTRAINT "orders_amount_check" CHECK ("orders"."amount_paise" > 0),
	CONSTRAINT "orders_payment_check" CHECK ("orders"."status" NOT IN ('PAID','REFUNDED') OR "orders"."provider_payment_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "payment_webhooks" (
	"provider_event_id" text PRIMARY KEY NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "orders_open_key" ON "orders" USING btree ("event_id") WHERE "orders"."status" = 'CREATED';--> statement-breakpoint
CREATE INDEX "orders_workspace_idx" ON "orders" USING btree ("workspace_id","id" DESC NULLS LAST);