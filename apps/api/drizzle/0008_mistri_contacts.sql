CREATE TABLE "mistris" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"phone_key" text NOT NULL,
	"other_phone" text,
	"trade" text NOT NULL,
	"area" text,
	"rate" text,
	"notes" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mistris_phoneKey_unique" UNIQUE("phone_key")
);
--> statement-breakpoint
CREATE INDEX "mistris_trade_index" ON "mistris" USING btree ("trade");