CREATE UNIQUE INDEX IF NOT EXISTS "calls_api_client_external_uq" ON "calls" USING btree ("client_id","external_call_id") WHERE "calls"."source" = 'API';--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "calls_api_client_url_uq" ON "calls" USING btree ("client_id","recording_url_hash") WHERE "calls"."source" = 'API';--> statement-breakpoint
DROP INDEX IF EXISTS "calls_client_external_uq";--> statement-breakpoint
DROP INDEX IF EXISTS "calls_client_url_uq";
