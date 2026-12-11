CREATE TYPE "public"."invoice_approval_type" AS ENUM('modification', 'send_to_technician');--> statement-breakpoint
ALTER TYPE "public"."invoice_audit_event_type" ADD VALUE 'technician_approval_requested';--> statement-breakpoint
ALTER TYPE "public"."invoice_audit_event_type" ADD VALUE 'technician_approval_approved';--> statement-breakpoint
ALTER TYPE "public"."invoice_audit_event_type" ADD VALUE 'technician_approval_rejected';--> statement-breakpoint
ALTER TYPE "public"."invoice_audit_event_type" ADD VALUE 'deleted';--> statement-breakpoint
ALTER TABLE "brake_service_price" DROP CONSTRAINT "brake_service_price_combo_unique";--> statement-breakpoint
ALTER TABLE "job_type" DROP CONSTRAINT "job_type_key_unique";--> statement-breakpoint
ALTER TABLE "job_type_exclusion" DROP CONSTRAINT "job_type_exclusion_pair_unique";--> statement-breakpoint
ALTER TABLE "powder_coat_color" DROP CONSTRAINT "powder_coat_color_key_unique";--> statement-breakpoint
ALTER TABLE "powder_coat_price" DROP CONSTRAINT "powder_coat_price_combo_unique";--> statement-breakpoint
ALTER TABLE "spot_polish_price" DROP CONSTRAINT "spot_polish_price_combo_unique";--> statement-breakpoint
ALTER TABLE "vehicle_size" DROP CONSTRAINT "vehicle_size_key_unique";--> statement-breakpoint
DROP INDEX "invoice_modification_request_one_pending";--> statement-breakpoint
ALTER TABLE "quote" ADD COLUMN "deleted_at" timestamp;--> statement-breakpoint
ALTER TABLE "quote" ADD COLUMN "deleted_by_id" text;--> statement-breakpoint
ALTER TABLE "location" ADD COLUMN "deleted_at" timestamp;--> statement-breakpoint
ALTER TABLE "invoice" ADD COLUMN "deleted_at" timestamp;--> statement-breakpoint
ALTER TABLE "invoice" ADD COLUMN "deleted_by_id" text;--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "deleted_at" timestamp;--> statement-breakpoint
ALTER TABLE "invoice_modification_request" ADD COLUMN "type" "invoice_approval_type" DEFAULT 'modification' NOT NULL;--> statement-breakpoint
ALTER TABLE "job" ADD COLUMN "reversed_at" timestamp;--> statement-breakpoint
ALTER TABLE "job" ADD COLUMN "reversal_reason" text;--> statement-breakpoint
ALTER TABLE "job" ADD COLUMN "deleted_at" timestamp;--> statement-breakpoint
ALTER TABLE "service_price" ADD COLUMN "deleted_at" timestamp;--> statement-breakpoint
ALTER TABLE "brake_service_price" ADD COLUMN "deleted_at" timestamp;--> statement-breakpoint
ALTER TABLE "job_type" ADD COLUMN "deleted_at" timestamp;--> statement-breakpoint
ALTER TABLE "job_type_exclusion" ADD COLUMN "deleted_at" timestamp;--> statement-breakpoint
ALTER TABLE "powder_coat_color" ADD COLUMN "deleted_at" timestamp;--> statement-breakpoint
ALTER TABLE "powder_coat_price" ADD COLUMN "deleted_at" timestamp;--> statement-breakpoint
ALTER TABLE "spot_polish_price" ADD COLUMN "deleted_at" timestamp;--> statement-breakpoint
ALTER TABLE "vehicle_size" ADD COLUMN "deleted_at" timestamp;--> statement-breakpoint
ALTER TABLE "quote" ADD CONSTRAINT "quote_deleted_by_id_user_id_fk" FOREIGN KEY ("deleted_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_deleted_by_id_user_id_fk" FOREIGN KEY ("deleted_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "quote_deletedAt_idx" ON "quote" USING btree ("deleted_at");--> statement-breakpoint
CREATE INDEX "invoice_deletedAt_idx" ON "invoice" USING btree ("deleted_at");--> statement-breakpoint
CREATE INDEX "job_deletedAt_idx" ON "job" USING btree ("deleted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "brake_service_price_combo_unique" ON "brake_service_price" USING btree ("vehicle_size_id","unit","removal_included") WHERE "brake_service_price"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "job_type_key_unique" ON "job_type" USING btree ("key") WHERE "job_type"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "job_type_exclusion_pair_unique" ON "job_type_exclusion" USING btree ("job_type_a_id","job_type_b_id") WHERE "job_type_exclusion"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "powder_coat_color_key_unique" ON "powder_coat_color" USING btree ("key") WHERE "powder_coat_color"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "powder_coat_price_combo_unique" ON "powder_coat_price" USING btree ("min_size","max_size","scope","color_count") WHERE "powder_coat_price"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "spot_polish_price_combo_unique" ON "spot_polish_price" USING btree ("job_type_key","size_bucket") WHERE "spot_polish_price"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "vehicle_size_key_unique" ON "vehicle_size" USING btree ("key") WHERE "vehicle_size"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_modification_request_one_pending" ON "invoice_modification_request" USING btree ("invoice_id","type") WHERE "invoice_modification_request"."status" = 'pending';--> statement-breakpoint
UPDATE "job" SET "reversed_at" = "updated_at", "reversal_reason" = trim(substring("special_notes" from '.*\[REVERSED\]:\s*([^\n]*)')) WHERE "special_notes" LIKE '%[REVERSED]:%';
