CREATE TABLE "activity_logs" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"user_id" varchar(36),
	"client_id" varchar(36),
	"actor_name" varchar(255),
	"action" varchar(120) NOT NULL,
	"entity_type" varchar(80),
	"entity_id" varchar(80),
	"detail" jsonb,
	"ip" varchar(80),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agents" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"client_id" varchar(36) NOT NULL,
	"external_id" varchar(150),
	"name" varchar(255) NOT NULL,
	"team" varchar(100),
	"supervisor" varchar(150),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "alert_rules" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"client_id" varchar(36) NOT NULL,
	"campaign_id" varchar(36),
	"name" varchar(255) NOT NULL,
	"trigger_type" varchar(40) NOT NULL,
	"parameter_id" varchar(36),
	"operator" varchar(10) DEFAULT 'LT' NOT NULL,
	"threshold" double precision,
	"severity" varchar(20) DEFAULT 'HIGH' NOT NULL,
	"recipients" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cc" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"mode" varchar(20) DEFAULT 'IMMEDIATE' NOT NULL,
	"cooldown_minutes" integer DEFAULT 30 NOT NULL,
	"requires_approval" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "alerts" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"client_id" varchar(36) NOT NULL,
	"call_id" varchar(36),
	"rule_id" varchar(36),
	"type" varchar(50) NOT NULL,
	"severity" varchar(20) DEFAULT 'HIGH' NOT NULL,
	"subject" varchar(500) NOT NULL,
	"message" text NOT NULL,
	"status" varchar(20) DEFAULT 'OPEN' NOT NULL,
	"dedupe_key" varchar(255) NOT NULL,
	"requires_approval" boolean DEFAULT false NOT NULL,
	"acknowledged_by" varchar(36),
	"acknowledged_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_parameter_results" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"audit_id" varchar(36) NOT NULL,
	"call_id" varchar(36) NOT NULL,
	"parameter_id" varchar(36),
	"parameter_code" varchar(40) NOT NULL,
	"parameter_name" varchar(255) NOT NULL,
	"category" varchar(80) DEFAULT 'General' NOT NULL,
	"status" varchar(30) NOT NULL,
	"earned_score" double precision DEFAULT 0 NOT NULL,
	"max_score" double precision DEFAULT 0 NOT NULL,
	"weight" double precision DEFAULT 1 NOT NULL,
	"weighted_earned" double precision DEFAULT 0 NOT NULL,
	"reason" text,
	"evidence" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"confidence" double precision,
	"needs_review" boolean DEFAULT false NOT NULL,
	"is_critical" boolean DEFAULT false NOT NULL,
	"source" varchar(20) DEFAULT 'AI' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_parameters" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"client_id" varchar(36) NOT NULL,
	"code" varchar(40) NOT NULL,
	"name" varchar(255) NOT NULL,
	"category" varchar(80) DEFAULT 'General' NOT NULL,
	"description" text,
	"instructions" text,
	"positive_examples" text,
	"negative_examples" text,
	"max_score" integer DEFAULT 10 NOT NULL,
	"weight" double precision DEFAULT 1 NOT NULL,
	"evaluation_type" varchar(30) DEFAULT 'PASS_FAIL' NOT NULL,
	"critical_violation" boolean DEFAULT false NOT NULL,
	"mandatory" boolean DEFAULT false NOT NULL,
	"alert_severity" varchar(20) DEFAULT 'MEDIUM' NOT NULL,
	"alert_enabled" boolean DEFAULT false NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audits" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"call_id" varchar(36) NOT NULL,
	"client_id" varchar(36) NOT NULL,
	"prompt_id" varchar(36),
	"prompt_version" integer,
	"model" varchar(80),
	"is_simulated" boolean DEFAULT false NOT NULL,
	"raw_output" jsonb,
	"summary" text,
	"customer_intent" text,
	"call_outcome" text,
	"customer_sentiment" varchar(50),
	"agent_sentiment" varchar(50),
	"score" double precision,
	"coverage" double precision,
	"band" varchar(30),
	"passing_score" integer,
	"status" varchar(30) DEFAULT 'COMPLETED' NOT NULL,
	"needs_human_review" boolean DEFAULT false NOT NULL,
	"config_snapshot" jsonb,
	"token_usage" jsonb,
	"strengths" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"improvements" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"coaching" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"compliance_risks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "call_cost_ledger" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"client_id" varchar(36) NOT NULL,
	"call_id" varchar(36),
	"audit_id" varchar(36),
	"amount" numeric(12, 2) NOT NULL,
	"currency" varchar(10) DEFAULT 'INR' NOT NULL,
	"entry_type" varchar(20) NOT NULL,
	"reason" varchar(255) NOT NULL,
	"balance_after" numeric(12, 2) NOT NULL,
	"created_by" varchar(36),
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "calls" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"ref" varchar(32) NOT NULL,
	"client_id" varchar(36) NOT NULL,
	"campaign_id" varchar(36),
	"batch_id" varchar(36),
	"external_call_id" varchar(150),
	"agent_id" varchar(60),
	"agent_name" varchar(255),
	"supervisor" varchar(150),
	"team" varchar(100),
	"customer_phone" varchar(40),
	"call_date" timestamp with time zone,
	"duration_seconds" integer,
	"disposition" varchar(64),
	"language" varchar(16) DEFAULT 'auto' NOT NULL,
	"recording_url" text NOT NULL,
	"recording_url_hash" varchar(64),
	"status" varchar(40) DEFAULT 'UPLOADED' NOT NULL,
	"stt_call_id" varchar(80),
	"latest_audit_id" varchar(36),
	"score" double precision,
	"band" varchar(30),
	"passing_score" integer,
	"critical_violations" integer DEFAULT 0 NOT NULL,
	"needs_review" boolean DEFAULT false NOT NULL,
	"retry_count" integer DEFAULT 0 NOT NULL,
	"processing_ms" integer,
	"cost_amount" numeric(12, 2),
	"failure_reason" text,
	"audit_reason" varchar(80),
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"source" varchar(10) DEFAULT 'UPLOAD' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "campaigns" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"client_id" varchar(36) NOT NULL,
	"name" varchar(150) NOT NULL,
	"description" text,
	"language" varchar(16) DEFAULT 'auto' NOT NULL,
	"passing_score" integer,
	"min_audio_duration_seconds" integer,
	"min_speech_duration_seconds" integer,
	"min_transcript_words" integer,
	"min_audit_coverage_percent" integer,
	"skip_gemini_for_ineligible" boolean,
	"save_transcription_for_skipped" boolean,
	"prompt_id" varchar(36),
	"critical_violation_rules" jsonb DEFAULT '{"autoFail":true,"scoreCap":null,"manualReview":true}'::jsonb NOT NULL,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "client_api_keys" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"client_id" varchar(36) NOT NULL,
	"name" varchar(150) NOT NULL,
	"key_hash" varchar(128) NOT NULL,
	"key_prefix" varchar(40) NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_by" varchar(36),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "clients" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"code" varchar(30) NOT NULL,
	"name" varchar(255) NOT NULL,
	"logo_url" text,
	"industry" varchar(255),
	"contact_name" varchar(255),
	"contact_email" varchar(255),
	"contact_phone" varchar(50),
	"address" varchar(500),
	"timezone" varchar(64) DEFAULT 'Asia/Kolkata' NOT NULL,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"default_language" varchar(16) DEFAULT 'auto' NOT NULL,
	"passing_score" integer DEFAULT 80 NOT NULL,
	"min_audio_duration_seconds" integer DEFAULT 15 NOT NULL,
	"min_speech_duration_seconds" integer DEFAULT 10 NOT NULL,
	"min_transcript_words" integer DEFAULT 15 NOT NULL,
	"min_audit_coverage_percent" integer DEFAULT 70 NOT NULL,
	"skip_gemini_for_ineligible" boolean DEFAULT true NOT NULL,
	"save_transcription_for_skipped" boolean DEFAULT true NOT NULL,
	"balance_amount" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"currency" varchar(10) DEFAULT 'INR' NOT NULL,
	"cost_per_successful_audit" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"score_bands" jsonb,
	"critical_alert_recipients" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cc_recipients" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"daily_report_recipients" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"weekly_report_recipients" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"notes" text,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "email_templates" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"client_id" varchar(36),
	"key" varchar(100) NOT NULL,
	"name" varchar(255) NOT NULL,
	"subject" varchar(500) NOT NULL,
	"body" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "generated_reports" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"client_id" varchar(36),
	"created_by" varchar(36),
	"type" varchar(50) NOT NULL,
	"format" varchar(10) NOT NULL,
	"status" varchar(20) DEFAULT 'READY' NOT NULL,
	"file_name" varchar(255) NOT NULL,
	"rows" integer DEFAULT 0 NOT NULL,
	"filters" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_attempts" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"job_id" varchar(36) NOT NULL,
	"attempt" integer NOT NULL,
	"stage" varchar(30) NOT NULL,
	"worker" varchar(120),
	"status" varchar(20) NOT NULL,
	"error" text,
	"duration_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "manual_audit_reviews" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"call_id" varchar(36) NOT NULL,
	"audit_id" varchar(36),
	"reviewer_id" varchar(36),
	"reviewer_name" varchar(255),
	"decision" varchar(20) NOT NULL,
	"final_score" double precision,
	"band" varchar(30),
	"reason" text NOT NULL,
	"overrides" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_jobs" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"client_id" varchar(36) NOT NULL,
	"alert_id" varchar(36),
	"kind" varchar(20) DEFAULT 'ALERT' NOT NULL,
	"recipient" varchar(255) NOT NULL,
	"cc" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"subject" varchar(500) NOT NULL,
	"body" text NOT NULL,
	"status" varchar(20) DEFAULT 'PENDING' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"provider" varchar(100),
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_logs" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"notification_id" varchar(36) NOT NULL,
	"provider" varchar(100),
	"status" varchar(20) NOT NULL,
	"response" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "processing_jobs" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"call_id" varchar(36),
	"client_id" varchar(36),
	"stage" varchar(30) NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"priority" integer DEFAULT 5 NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 3 NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_until" timestamp with time zone,
	"locked_by" varchar(120),
	"last_error" text,
	"duration_ms" integer,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prompt_templates" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"client_id" varchar(36) NOT NULL,
	"campaign_id" varchar(36),
	"name" varchar(255) NOT NULL,
	"system_instructions" text NOT NULL,
	"business_context" text,
	"audit_instructions" text,
	"compliance_requirements" text,
	"output_language" varchar(40) DEFAULT 'English' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"status" varchar(20) DEFAULT 'DRAFT' NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"created_by" varchar(36),
	"updated_by" varchar(36),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prompt_versions" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"prompt_id" varchar(36) NOT NULL,
	"version" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"note" text,
	"created_by" varchar(36),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "system_settings" (
	"key" varchar(64) PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by" varchar(36),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "transcriptions" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"call_id" varchar(36) NOT NULL,
	"stt_call_id" varchar(80),
	"language" varchar(16),
	"transcript" text NOT NULL,
	"segments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"vad" jsonb,
	"audio_metrics" jsonb,
	"raw_response" jsonb,
	"word_count" integer DEFAULT 0 NOT NULL,
	"words_per_minute" double precision,
	"duration_seconds" double precision,
	"speech_percentage" double precision,
	"quality_status" varchar(20) DEFAULT 'RELIABLE' NOT NULL,
	"quality_flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"provider" varchar(80) DEFAULT 'external-stt' NOT NULL,
	"model" varchar(80),
	"is_simulated" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "upload_batches" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"client_id" varchar(36) NOT NULL,
	"campaign_id" varchar(36) NOT NULL,
	"file_name" varchar(255) NOT NULL,
	"file_size" integer DEFAULT 0 NOT NULL,
	"idempotency_key" varchar(64),
	"total_rows" integer DEFAULT 0 NOT NULL,
	"imported_rows" integer DEFAULT 0 NOT NULL,
	"duplicate_rows" integer DEFAULT 0 NOT NULL,
	"invalid_rows" integer DEFAULT 0 NOT NULL,
	"mapping" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"errors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" varchar(20) DEFAULT 'IMPORTED' NOT NULL,
	"created_by" varchar(36),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"email" varchar(255) NOT NULL,
	"name" varchar(255) NOT NULL,
	"phone" varchar(50),
	"designation" varchar(150),
	"password_hash" varchar(255) NOT NULL,
	"role" varchar(30) DEFAULT 'VIEWER' NOT NULL,
	"client_id" varchar(36),
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"menu_access" jsonb DEFAULT 'null'::jsonb,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "violations" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"client_id" varchar(36) NOT NULL,
	"call_id" varchar(36) NOT NULL,
	"audit_id" varchar(36),
	"parameter_id" varchar(36),
	"parameter_name" varchar(255),
	"type" varchar(80) NOT NULL,
	"severity" varchar(20) DEFAULT 'MEDIUM' NOT NULL,
	"description" text,
	"evidence" text,
	"start_seconds" double precision,
	"end_seconds" double precision,
	"speaker" varchar(60),
	"attribution_confidence" double precision,
	"needs_review" boolean DEFAULT false NOT NULL,
	"verified" boolean DEFAULT false NOT NULL,
	"source" varchar(20) DEFAULT 'AI' NOT NULL,
	"status" varchar(20) DEFAULT 'OPEN' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_deliveries" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"endpoint_id" varchar(36) NOT NULL,
	"call_id" varchar(36),
	"event" varchar(50) NOT NULL,
	"status" varchar(20) DEFAULT 'PENDING' NOT NULL,
	"response_code" integer,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_endpoints" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"client_id" varchar(36) NOT NULL,
	"url" text NOT NULL,
	"secret" varchar(255) NOT NULL,
	"events" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alert_rules" ADD CONSTRAINT "alert_rules_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alert_rules" ADD CONSTRAINT "alert_rules_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alert_rules" ADD CONSTRAINT "alert_rules_parameter_id_audit_parameters_id_fk" FOREIGN KEY ("parameter_id") REFERENCES "public"."audit_parameters"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_acknowledged_by_users_id_fk" FOREIGN KEY ("acknowledged_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_parameter_results" ADD CONSTRAINT "audit_parameter_results_audit_id_audits_id_fk" FOREIGN KEY ("audit_id") REFERENCES "public"."audits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_parameter_results" ADD CONSTRAINT "audit_parameter_results_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_parameter_results" ADD CONSTRAINT "audit_parameter_results_parameter_id_audit_parameters_id_fk" FOREIGN KEY ("parameter_id") REFERENCES "public"."audit_parameters"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_parameters" ADD CONSTRAINT "audit_parameters_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audits" ADD CONSTRAINT "audits_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audits" ADD CONSTRAINT "audits_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audits" ADD CONSTRAINT "audits_prompt_id_prompt_templates_id_fk" FOREIGN KEY ("prompt_id") REFERENCES "public"."prompt_templates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_cost_ledger" ADD CONSTRAINT "call_cost_ledger_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_cost_ledger" ADD CONSTRAINT "call_cost_ledger_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_cost_ledger" ADD CONSTRAINT "call_cost_ledger_audit_id_audits_id_fk" FOREIGN KEY ("audit_id") REFERENCES "public"."audits"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_cost_ledger" ADD CONSTRAINT "call_cost_ledger_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_batch_id_upload_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."upload_batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_api_keys" ADD CONSTRAINT "client_api_keys_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_api_keys" ADD CONSTRAINT "client_api_keys_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_templates" ADD CONSTRAINT "email_templates_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generated_reports" ADD CONSTRAINT "generated_reports_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generated_reports" ADD CONSTRAINT "generated_reports_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_attempts" ADD CONSTRAINT "job_attempts_job_id_processing_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."processing_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manual_audit_reviews" ADD CONSTRAINT "manual_audit_reviews_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manual_audit_reviews" ADD CONSTRAINT "manual_audit_reviews_audit_id_audits_id_fk" FOREIGN KEY ("audit_id") REFERENCES "public"."audits"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manual_audit_reviews" ADD CONSTRAINT "manual_audit_reviews_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_jobs" ADD CONSTRAINT "notification_jobs_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_jobs" ADD CONSTRAINT "notification_jobs_alert_id_alerts_id_fk" FOREIGN KEY ("alert_id") REFERENCES "public"."alerts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_logs" ADD CONSTRAINT "notification_logs_notification_id_notification_jobs_id_fk" FOREIGN KEY ("notification_id") REFERENCES "public"."notification_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "processing_jobs" ADD CONSTRAINT "processing_jobs_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "processing_jobs" ADD CONSTRAINT "processing_jobs_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompt_templates" ADD CONSTRAINT "prompt_templates_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompt_templates" ADD CONSTRAINT "prompt_templates_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompt_templates" ADD CONSTRAINT "prompt_templates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompt_templates" ADD CONSTRAINT "prompt_templates_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompt_versions" ADD CONSTRAINT "prompt_versions_prompt_id_prompt_templates_id_fk" FOREIGN KEY ("prompt_id") REFERENCES "public"."prompt_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompt_versions" ADD CONSTRAINT "prompt_versions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "system_settings" ADD CONSTRAINT "system_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transcriptions" ADD CONSTRAINT "transcriptions_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_batches" ADD CONSTRAINT "upload_batches_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_batches" ADD CONSTRAINT "upload_batches_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_batches" ADD CONSTRAINT "upload_batches_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "violations" ADD CONSTRAINT "violations_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "violations" ADD CONSTRAINT "violations_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "violations" ADD CONSTRAINT "violations_audit_id_audits_id_fk" FOREIGN KEY ("audit_id") REFERENCES "public"."audits"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "violations" ADD CONSTRAINT "violations_parameter_id_audit_parameters_id_fk" FOREIGN KEY ("parameter_id") REFERENCES "public"."audit_parameters"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_endpoint_id_webhook_endpoints_id_fk" FOREIGN KEY ("endpoint_id") REFERENCES "public"."webhook_endpoints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_logs_client_idx" ON "activity_logs" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "activity_logs_action_idx" ON "activity_logs" USING btree ("action");--> statement-breakpoint
CREATE UNIQUE INDEX "agents_client_external_uq" ON "agents" USING btree ("client_id","external_id");--> statement-breakpoint
CREATE INDEX "alert_rules_client_idx" ON "alert_rules" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "alerts_client_idx" ON "alerts" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "alerts_status_idx" ON "alerts" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "alerts_dedupe_uq" ON "alerts" USING btree ("dedupe_key");--> statement-breakpoint
CREATE INDEX "audit_results_audit_idx" ON "audit_parameter_results" USING btree ("audit_id");--> statement-breakpoint
CREATE INDEX "audit_results_call_idx" ON "audit_parameter_results" USING btree ("call_id");--> statement-breakpoint
CREATE INDEX "audit_params_client_idx" ON "audit_parameters" USING btree ("client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "audit_params_client_code_uq" ON "audit_parameters" USING btree ("client_id","code");--> statement-breakpoint
CREATE INDEX "audits_call_idx" ON "audits" USING btree ("call_id");--> statement-breakpoint
CREATE INDEX "audits_client_idx" ON "audits" USING btree ("client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "call_cost_ledger_call_uq" ON "call_cost_ledger" USING btree ("call_id");--> statement-breakpoint
CREATE INDEX "call_cost_ledger_client_idx" ON "call_cost_ledger" USING btree ("client_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "calls_client_external_uq" ON "calls" USING btree ("client_id","external_call_id");--> statement-breakpoint
CREATE UNIQUE INDEX "calls_client_url_uq" ON "calls" USING btree ("client_id","recording_url_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "calls_ref_uq" ON "calls" USING btree ("ref");--> statement-breakpoint
CREATE INDEX "calls_client_date_idx" ON "calls" USING btree ("client_id","call_date");--> statement-breakpoint
CREATE INDEX "calls_status_idx" ON "calls" USING btree ("status");--> statement-breakpoint
CREATE INDEX "calls_campaign_idx" ON "calls" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "calls_agent_idx" ON "calls" USING btree ("client_id","agent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "campaigns_client_name_uq" ON "campaigns" USING btree ("client_id","name");--> statement-breakpoint
CREATE INDEX "api_keys_client_idx" ON "client_api_keys" USING btree ("client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "api_keys_prefix_uq" ON "client_api_keys" USING btree ("key_prefix");--> statement-breakpoint
CREATE UNIQUE INDEX "clients_code_uq" ON "clients" USING btree ("code");--> statement-breakpoint
CREATE INDEX "clients_status_idx" ON "clients" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "email_templates_key_uq" ON "email_templates" USING btree ("client_id","key");--> statement-breakpoint
CREATE INDEX "generated_reports_client_idx" ON "generated_reports" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "job_attempts_job_idx" ON "job_attempts" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "manual_audit_reviews_call_idx" ON "manual_audit_reviews" USING btree ("call_id");--> statement-breakpoint
CREATE INDEX "notification_jobs_client_idx" ON "notification_jobs" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "notification_jobs_status_idx" ON "notification_jobs" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "notif_alert_recipient_uq" ON "notification_jobs" USING btree ("alert_id","recipient","kind");--> statement-breakpoint
CREATE INDEX "notification_logs_notification_idx" ON "notification_logs" USING btree ("notification_id");--> statement-breakpoint
CREATE INDEX "jobs_status_idx" ON "processing_jobs" USING btree ("status","available_at");--> statement-breakpoint
CREATE INDEX "jobs_call_idx" ON "processing_jobs" USING btree ("call_id");--> statement-breakpoint
CREATE INDEX "jobs_client_idx" ON "processing_jobs" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "prompt_templates_client_idx" ON "prompt_templates" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "prompt_versions_prompt_idx" ON "prompt_versions" USING btree ("prompt_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prompt_versions_prompt_version_uq" ON "prompt_versions" USING btree ("prompt_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "transcriptions_call_uq" ON "transcriptions" USING btree ("call_id");--> statement-breakpoint
CREATE INDEX "upload_batches_client_idx" ON "upload_batches" USING btree ("client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "upload_batches_idem_uq" ON "upload_batches" USING btree ("client_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_uq" ON "users" USING btree ("email");--> statement-breakpoint
CREATE INDEX "users_client_idx" ON "users" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "violations_client_idx" ON "violations" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "violations_call_idx" ON "violations" USING btree ("call_id");--> statement-breakpoint
CREATE INDEX "webhook_deliveries_endpoint_idx" ON "webhook_deliveries" USING btree ("endpoint_id");--> statement-breakpoint
CREATE INDEX "webhook_endpoints_client_idx" ON "webhook_endpoints" USING btree ("client_id");
--> statement-breakpoint
ALTER TABLE public."activity_logs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."agents" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."alert_rules" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."alerts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."audit_parameter_results" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."audit_parameters" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."audits" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."call_cost_ledger" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."calls" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."campaigns" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."client_api_keys" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."clients" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."email_templates" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."generated_reports" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."job_attempts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."manual_audit_reviews" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."notification_jobs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."notification_logs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."processing_jobs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."prompt_templates" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."prompt_versions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."system_settings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."transcriptions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."upload_batches" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."users" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."violations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."webhook_deliveries" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public."webhook_endpoints" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE public."activity_logs", public."agents", public."alert_rules", public."alerts", public."audit_parameter_results", public."audit_parameters", public."audits", public."call_cost_ledger", public."calls", public."campaigns", public."client_api_keys", public."clients", public."email_templates", public."generated_reports", public."job_attempts", public."manual_audit_reviews", public."notification_jobs", public."notification_logs", public."processing_jobs", public."prompt_templates", public."prompt_versions", public."system_settings", public."transcriptions", public."upload_batches", public."users", public."violations", public."webhook_deliveries", public."webhook_endpoints" FROM PUBLIC, anon, authenticated;
