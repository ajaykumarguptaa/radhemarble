CREATE TABLE "customer_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"phone_key" text,
	"address" text,
	"note" text,
	"language" text,
	"reminders_off" boolean DEFAULT false NOT NULL,
	"promised_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_accounts_phoneKey_unique" UNIQUE("phone_key")
);
--> statement-breakpoint
CREATE TABLE "due_followups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"note" text,
	"promised_on" date,
	"due" numeric(14, 2) NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "due_receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"account_id" uuid NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"waived" numeric(14, 2) DEFAULT '0' NOT NULL,
	"method" text NOT NULL,
	"reference" text,
	"note" text,
	"received_on" date NOT NULL,
	"voided_at" timestamp with time zone,
	"void_reason" text,
	"idempotency_key" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "due_receipts_number_unique" UNIQUE("number"),
	CONSTRAINT "due_receipts_idempotencyKey_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "due_receipts_ck" CHECK ("due_receipts"."amount" >= 0 and "due_receipts"."waived" >= 0 and "due_receipts"."amount" + "due_receipts"."waived" > 0)
);
--> statement-breakpoint
CREATE TABLE "old_dues" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"account_id" uuid NOT NULL,
	"day" date NOT NULL,
	"due_on" date,
	"note" text,
	"amount" numeric(14, 2) NOT NULL,
	"paid_total" numeric(14, 2) DEFAULT '0' NOT NULL,
	"written_off" numeric(14, 2) DEFAULT '0' NOT NULL,
	"is_cancelled" boolean DEFAULT false NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "old_dues_number_unique" UNIQUE("number"),
	CONSTRAINT "old_dues_ck" CHECK ("old_dues"."amount" > 0 and "old_dues"."paid_total" >= 0 and "old_dues"."written_off" >= 0 and "old_dues"."paid_total" + "old_dues"."written_off" <= "old_dues"."amount")
);
--> statement-breakpoint
ALTER TABLE "sales" DROP CONSTRAINT "sales_money_ck";--> statement-breakpoint
ALTER TABLE "sale_payments" ALTER COLUMN "sale_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "sale_payments" ADD COLUMN "old_due_id" uuid;--> statement-breakpoint
ALTER TABLE "sale_payments" ADD COLUMN "receipt_id" uuid;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "written_off" numeric(14, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "account_id" uuid;--> statement-breakpoint
-- Past sales join one account per phone number, or per name where no number was taken.
INSERT INTO "customer_accounts" ("name", "phone", "phone_key", "address")
  SELECT DISTINCT ON (nullif(right(regexp_replace(coalesce(customer_phone, ''), '\D', '', 'g'), 10), '')) customer_name, customer_phone, nullif(right(regexp_replace(coalesce(customer_phone, ''), '\D', '', 'g'), 10), ''), customer_address FROM "sales" WHERE nullif(right(regexp_replace(coalesce(customer_phone, ''), '\D', '', 'g'), 10), '') IS NOT NULL ORDER BY nullif(right(regexp_replace(coalesce(customer_phone, ''), '\D', '', 'g'), 10), ''), created_at DESC;--> statement-breakpoint
INSERT INTO "customer_accounts" ("name", "address")
  SELECT DISTINCT ON (lower(customer_name)) customer_name, customer_address FROM "sales" WHERE nullif(right(regexp_replace(coalesce(customer_phone, ''), '\D', '', 'g'), 10), '') IS NULL ORDER BY lower(customer_name), created_at DESC;--> statement-breakpoint
UPDATE "sales" s SET "account_id" = a.id FROM "customer_accounts" a
  WHERE CASE WHEN nullif(right(regexp_replace(coalesce(s.customer_phone, ''), '\D', '', 'g'), 10), '') IS NULL THEN a.phone_key IS NULL AND lower(a.name) = lower(s.customer_name) ELSE a.phone_key = nullif(right(regexp_replace(coalesce(s.customer_phone, ''), '\D', '', 'g'), 10), '') END;--> statement-breakpoint
ALTER TABLE "sales" ALTER COLUMN "account_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "due_on" date;--> statement-breakpoint
ALTER TABLE "due_followups" ADD CONSTRAINT "due_followups_account_id_customer_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."customer_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "due_followups" ADD CONSTRAINT "due_followups_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "due_receipts" ADD CONSTRAINT "due_receipts_account_id_customer_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."customer_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "due_receipts" ADD CONSTRAINT "due_receipts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "old_dues" ADD CONSTRAINT "old_dues_account_id_customer_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."customer_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "old_dues" ADD CONSTRAINT "old_dues_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "customer_accounts_name_idx" ON "customer_accounts" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "due_followups_account_id_created_at_index" ON "due_followups" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE INDEX "due_receipts_account_id_index" ON "due_receipts" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "due_receipts_received_on_index" ON "due_receipts" USING btree ("received_on");--> statement-breakpoint
CREATE INDEX "old_dues_account_id_index" ON "old_dues" USING btree ("account_id");--> statement-breakpoint
ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_old_due_id_old_dues_id_fk" FOREIGN KEY ("old_due_id") REFERENCES "public"."old_dues"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_receipt_id_due_receipts_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "public"."due_receipts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_account_id_customer_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."customer_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sale_payments_old_due_id_index" ON "sale_payments" USING btree ("old_due_id");--> statement-breakpoint
CREATE INDEX "sale_payments_receipt_id_index" ON "sale_payments" USING btree ("receipt_id");--> statement-breakpoint
CREATE INDEX "sales_account_id_index" ON "sales" USING btree ("account_id");--> statement-breakpoint
ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_one_ck" CHECK (num_nonnulls("sale_payments"."sale_id", "sale_payments"."old_due_id") = 1);--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_money_ck" CHECK ("sales"."total" >= 0 and "sales"."paid_total" >= 0 and "sales"."written_off" >= 0 and "sales"."returned_total" between 0 and "sales"."total");