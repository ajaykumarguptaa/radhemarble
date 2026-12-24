ALTER TABLE "sale_items" ADD COLUMN "hsn_code" text;--> statement-breakpoint
ALTER TABLE "sale_return_items" ADD COLUMN "net_total" numeric(14, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "sale_return_items" ADD COLUMN "tax" numeric(14, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "seller_gstin" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "place_of_supply" text;--> statement-breakpoint
-- Bills made before this printed the shop's GSTIN from settings (or its built-in default), so that is what they keep.
UPDATE "sales" SET "seller_gstin" = g.v FROM (SELECT upper(trim(coalesce((SELECT "value"->>'gstin' FROM "business_settings" WHERE "key" = 'business'), '09CWPPG8120C1ZK'))) AS v) g WHERE g.v ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$';--> statement-breakpoint
UPDATE "sales" SET "place_of_supply" = coalesce(left("customer_gstin", 2), left("seller_gstin", 2)) WHERE "seller_gstin" IS NOT NULL;--> statement-breakpoint
UPDATE "sale_return_items" r SET "net_total" = round(i."net_total" * r."quantity" / i."quantity", 2), "tax" = round(i."tax" * r."quantity" / i."quantity", 2) FROM "sale_items" i WHERE i."id" = r."sale_item_id";
