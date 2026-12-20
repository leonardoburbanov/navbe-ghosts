ALTER TABLE "run" ADD COLUMN "batch_id" uuid;--> statement-breakpoint
CREATE INDEX "run_batch_idx" ON "run" USING btree ("batch_id");