ALTER TYPE "public"."movement_type" ADD VALUE 'sale';--> statement-breakpoint
CREATE TABLE "document_counters" (
	"key" text PRIMARY KEY NOT NULL,
	"value" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sale_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sale_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"slab_id" uuid,
	"warehouse_id" uuid NOT NULL,
	"product_name" text NOT NULL,
	"variant_name" text NOT NULL,
	"sku" text NOT NULL,
	"stock_unit" "stock_unit" NOT NULL,
	"quantity" numeric(14, 3) NOT NULL,
	"returned_qty" numeric(14, 3) DEFAULT 0 NOT NULL,
	"unit_price" numeric(14, 2) NOT NULL,
	"tax_rate" numeric(5, 2) NOT NULL,
	"line_total" numeric(14, 2) NOT NULL,
	"tax" numeric(14, 2) NOT NULL,
	"net_total" numeric(14, 2) NOT NULL,
	"unit_cost" numeric(14, 2) NOT NULL,
	CONSTRAINT "sale_items_qty_ck" CHECK ("sale_items"."quantity" > 0 and "sale_items"."returned_qty" between 0 and "sale_items"."quantity")
);
--> statement-breakpoint
CREATE TABLE "sale_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sale_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"method" text NOT NULL,
	"reference" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sale_payments_ck" CHECK ("sale_payments"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "sale_return_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sale_return_id" uuid NOT NULL,
	"sale_item_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"quantity" numeric(14, 3) NOT NULL,
	"condition" text NOT NULL,
	CONSTRAINT "sale_return_items_ck" CHECK ("sale_return_items"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "sale_returns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"sale_id" uuid NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"reason" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sale_returns_number_unique" UNIQUE("number")
);
--> statement-breakpoint
CREATE TABLE "sales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"sold_on" date NOT NULL,
	"status" text DEFAULT 'completed' NOT NULL,
	"customer_name" text NOT NULL,
	"customer_phone" text,
	"customer_gstin" text,
	"customer_address" text,
	"notes" text,
	"cancel_reason" text,
	"subtotal" numeric(14, 2) NOT NULL,
	"discount" numeric(14, 2) NOT NULL,
	"tax" numeric(14, 2) NOT NULL,
	"delivery" numeric(14, 2) NOT NULL,
	"total" numeric(14, 2) NOT NULL,
	"returned_total" numeric(14, 2) DEFAULT '0' NOT NULL,
	"paid_total" numeric(14, 2) DEFAULT '0' NOT NULL,
	"prices_include_tax" boolean NOT NULL,
	"idempotency_key" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_number_unique" UNIQUE("number"),
	CONSTRAINT "sales_idempotencyKey_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "sales_money_ck" CHECK ("sales"."total" >= 0 and "sales"."paid_total" >= 0 and "sales"."returned_total" between 0 and "sales"."total")
);
--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD COLUMN "number" text;--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD COLUMN "vehicle" text;--> statement-breakpoint
ALTER TABLE "warehouses" ADD COLUMN "contact_name" text;--> statement-breakpoint
ALTER TABLE "warehouses" ADD COLUMN "contact_phone" text;--> statement-breakpoint
ALTER TABLE "goods_receipts" ADD COLUMN "bill_date" date;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_slab_id_inventory_slabs_id_fk" FOREIGN KEY ("slab_id") REFERENCES "public"."inventory_slabs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_return_items" ADD CONSTRAINT "sale_return_items_sale_return_id_sale_returns_id_fk" FOREIGN KEY ("sale_return_id") REFERENCES "public"."sale_returns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_return_items" ADD CONSTRAINT "sale_return_items_sale_item_id_sale_items_id_fk" FOREIGN KEY ("sale_item_id") REFERENCES "public"."sale_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_return_items" ADD CONSTRAINT "sale_return_items_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_returns" ADD CONSTRAINT "sale_returns_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_returns" ADD CONSTRAINT "sale_returns_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sale_items_sale_id_index" ON "sale_items" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "sale_items_variant_id_index" ON "sale_items" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "sale_payments_sale_id_index" ON "sale_payments" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "sale_return_items_sale_return_id_index" ON "sale_return_items" USING btree ("sale_return_id");--> statement-breakpoint
CREATE INDEX "sale_returns_sale_id_index" ON "sale_returns" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "sales_sold_on_index" ON "sales" USING btree ("sold_on");--> statement-breakpoint
CREATE INDEX "sales_customer_phone_index" ON "sales" USING btree ("customer_phone");--> statement-breakpoint
CREATE INDEX "stock_transfers_number_index" ON "stock_transfers" USING btree ("number");--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_idempotencyKey_unique" UNIQUE("idempotency_key");