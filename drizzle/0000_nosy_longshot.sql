CREATE TABLE `activity_logs` (
	`id` varchar(36) NOT NULL,
	`client_id` varchar(36),
	`user_id` varchar(36),
	`actor_name` varchar(255),
	`action` varchar(100) NOT NULL,
	`entity_type` varchar(50),
	`entity_id` varchar(100),
	`detail` json,
	`ip` varchar(64),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `activity_logs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `agents` (
	`id` varchar(36) NOT NULL,
	`client_id` varchar(36) NOT NULL,
	`external_id` varchar(150),
	`name` varchar(255) NOT NULL,
	`team` varchar(100),
	`supervisor` varchar(150),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `agents_id` PRIMARY KEY(`id`),
	CONSTRAINT `agents_client_external_uq` UNIQUE(`client_id`,`external_id`)
);
--> statement-breakpoint
CREATE TABLE `alert_rules` (
	`id` varchar(36) NOT NULL,
	`client_id` varchar(36) NOT NULL,
	`campaign_id` varchar(36),
	`name` varchar(255) NOT NULL,
	`trigger_type` varchar(40) NOT NULL,
	`parameter_id` varchar(36),
	`operator` varchar(10) NOT NULL DEFAULT 'LT',
	`threshold` double,
	`severity` varchar(20) NOT NULL DEFAULT 'HIGH',
	`recipients` json NOT NULL DEFAULT ('[]'),
	`cc` json NOT NULL DEFAULT ('[]'),
	`enabled` boolean NOT NULL DEFAULT true,
	`mode` varchar(20) NOT NULL DEFAULT 'IMMEDIATE',
	`cooldown_minutes` int NOT NULL DEFAULT 30,
	`requires_approval` boolean NOT NULL DEFAULT false,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `alert_rules_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `alerts` (
	`id` varchar(36) NOT NULL,
	`client_id` varchar(36) NOT NULL,
	`call_id` varchar(36),
	`rule_id` varchar(36),
	`type` varchar(50) NOT NULL,
	`severity` varchar(20) NOT NULL DEFAULT 'HIGH',
	`subject` varchar(500) NOT NULL,
	`message` text NOT NULL,
	`status` varchar(20) NOT NULL DEFAULT 'OPEN',
	`dedupe_key` varchar(255) NOT NULL,
	`requires_approval` boolean NOT NULL DEFAULT false,
	`acknowledged_by` varchar(36),
	`acknowledged_at` timestamp,
	`resolved_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `alerts_id` PRIMARY KEY(`id`),
	CONSTRAINT `alerts_dedupe_uq` UNIQUE(`dedupe_key`)
);
--> statement-breakpoint
CREATE TABLE `audit_parameter_results` (
	`id` varchar(36) NOT NULL,
	`audit_id` varchar(36) NOT NULL,
	`call_id` varchar(36) NOT NULL,
	`parameter_id` varchar(36),
	`parameter_code` varchar(40) NOT NULL,
	`parameter_name` varchar(255) NOT NULL,
	`category` varchar(100),
	`status` varchar(20) NOT NULL,
	`earned_score` double NOT NULL DEFAULT 0,
	`max_score` double NOT NULL DEFAULT 0,
	`weight` double NOT NULL DEFAULT 1,
	`weighted_earned` double NOT NULL DEFAULT 0,
	`reason` text,
	`evidence` json NOT NULL DEFAULT ('[]'),
	`confidence` double,
	`needs_review` boolean NOT NULL DEFAULT false,
	`is_critical` boolean NOT NULL DEFAULT false,
	`source` varchar(10) NOT NULL DEFAULT 'AI',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `audit_parameter_results_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `audit_parameters` (
	`id` varchar(36) NOT NULL,
	`client_id` varchar(36) NOT NULL,
	`code` varchar(40) NOT NULL,
	`name` varchar(255) NOT NULL,
	`category` varchar(100) NOT NULL DEFAULT 'General',
	`description` text,
	`instructions` text,
	`positive_examples` text,
	`negative_examples` text,
	`max_score` int NOT NULL DEFAULT 10,
	`weight` double NOT NULL DEFAULT 1,
	`evaluation_type` varchar(20) NOT NULL DEFAULT 'PASS_FAIL',
	`critical_violation` boolean NOT NULL DEFAULT false,
	`mandatory` boolean NOT NULL DEFAULT false,
	`alert_severity` varchar(20) NOT NULL DEFAULT 'MEDIUM',
	`alert_enabled` boolean NOT NULL DEFAULT false,
	`display_order` int NOT NULL DEFAULT 0,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `audit_parameters_id` PRIMARY KEY(`id`),
	CONSTRAINT `audit_params_client_code_uq` UNIQUE(`client_id`,`code`)
);
--> statement-breakpoint
CREATE TABLE `audits` (
	`id` varchar(36) NOT NULL,
	`call_id` varchar(36) NOT NULL,
	`client_id` varchar(36) NOT NULL,
	`prompt_id` varchar(36),
	`prompt_version` int,
	`model` varchar(80),
	`is_simulated` boolean NOT NULL DEFAULT false,
	`raw_output` json,
	`summary` text,
	`customer_intent` text,
	`call_outcome` text,
	`customer_sentiment` varchar(50),
	`agent_sentiment` varchar(50),
	`score` double,
	`coverage` double,
	`band` varchar(30),
	`passing_score` int,
	`status` varchar(20) NOT NULL DEFAULT 'COMPLETED',
	`needs_human_review` boolean NOT NULL DEFAULT false,
	`config_snapshot` json,
	`token_usage` json,
	`strengths` json NOT NULL DEFAULT ('[]'),
	`improvements` json NOT NULL DEFAULT ('[]'),
	`coaching` json NOT NULL DEFAULT ('[]'),
	`compliance_risks` json NOT NULL DEFAULT ('[]'),
	`warnings` json NOT NULL DEFAULT ('[]'),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `audits_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `calls` (
	`id` varchar(36) NOT NULL,
	`ref` varchar(32) NOT NULL,
	`client_id` varchar(36) NOT NULL,
	`campaign_id` varchar(36),
	`batch_id` varchar(36),
	`external_call_id` varchar(150),
	`agent_id` varchar(60),
	`agent_name` varchar(255),
	`supervisor` varchar(150),
	`team` varchar(100),
	`customer_phone` varchar(40),
	`call_date` timestamp,
	`duration_seconds` int,
	`disposition` varchar(64),
	`language` varchar(16) NOT NULL DEFAULT 'auto',
	`recording_url` text NOT NULL,
	`status` varchar(40) NOT NULL DEFAULT 'UPLOADED',
	`stt_call_id` varchar(80),
	`latest_audit_id` varchar(36),
	`score` double,
	`band` varchar(30),
	`passing_score` int,
	`critical_violations` int NOT NULL DEFAULT 0,
	`needs_review` boolean NOT NULL DEFAULT false,
	`retry_count` int NOT NULL DEFAULT 0,
	`processing_ms` int,
	`failure_reason` text,
	`metadata` json NOT NULL DEFAULT ('{}'),
	`source` varchar(10) NOT NULL DEFAULT 'UPLOAD',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `calls_id` PRIMARY KEY(`id`),
	CONSTRAINT `calls_client_external_uq` UNIQUE(`client_id`,`external_call_id`),
	CONSTRAINT `calls_ref_uq` UNIQUE(`ref`)
);
--> statement-breakpoint
CREATE TABLE `campaigns` (
	`id` varchar(36) NOT NULL,
	`client_id` varchar(36) NOT NULL,
	`name` varchar(150) NOT NULL,
	`description` text,
	`language` varchar(16) NOT NULL DEFAULT 'auto',
	`passing_score` int,
	`prompt_id` varchar(36),
	`critical_violation_rules` json NOT NULL DEFAULT ('{"autoFail":true,"scoreCap":null,"manualReview":true}'),
	`status` varchar(20) NOT NULL DEFAULT 'ACTIVE',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `campaigns_id` PRIMARY KEY(`id`),
	CONSTRAINT `campaigns_client_name_uq` UNIQUE(`client_id`,`name`)
);
--> statement-breakpoint
CREATE TABLE `client_api_keys` (
	`id` varchar(36) NOT NULL,
	`client_id` varchar(36) NOT NULL,
	`name` varchar(150) NOT NULL,
	`key_hash` varchar(128) NOT NULL,
	`key_prefix` varchar(40) NOT NULL,
	`last_used_at` timestamp,
	`revoked_at` timestamp,
	`created_by` varchar(36),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `client_api_keys_id` PRIMARY KEY(`id`),
	CONSTRAINT `api_keys_prefix_uq` UNIQUE(`key_prefix`)
);
--> statement-breakpoint
CREATE TABLE `clients` (
	`id` varchar(36) NOT NULL,
	`code` varchar(30) NOT NULL,
	`name` varchar(255) NOT NULL,
	`logo_url` text,
	`industry` varchar(255),
	`contact_name` varchar(255),
	`contact_email` varchar(255),
	`contact_phone` varchar(50),
	`address` varchar(500),
	`timezone` varchar(64) NOT NULL DEFAULT 'Asia/Kolkata',
	`status` varchar(20) NOT NULL DEFAULT 'ACTIVE',
	`default_language` varchar(16) NOT NULL DEFAULT 'auto',
	`passing_score` int NOT NULL DEFAULT 80,
	`score_bands` json,
	`critical_alert_recipients` json NOT NULL DEFAULT ('[]'),
	`cc_recipients` json NOT NULL DEFAULT ('[]'),
	`daily_report_recipients` json NOT NULL DEFAULT ('[]'),
	`weekly_report_recipients` json NOT NULL DEFAULT ('[]'),
	`notes` text,
	`settings` json NOT NULL DEFAULT ('{}'),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()),
	`deleted_at` timestamp,
	CONSTRAINT `clients_id` PRIMARY KEY(`id`),
	CONSTRAINT `clients_code_uq` UNIQUE(`code`)
);
--> statement-breakpoint
CREATE TABLE `email_templates` (
	`id` varchar(36) NOT NULL,
	`client_id` varchar(36),
	`key` varchar(100) NOT NULL,
	`name` varchar(255) NOT NULL,
	`subject` varchar(500) NOT NULL,
	`body` text NOT NULL,
	`updated_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `email_templates_id` PRIMARY KEY(`id`),
	CONSTRAINT `email_templates_key_uq` UNIQUE(`client_id`,`key`)
);
--> statement-breakpoint
CREATE TABLE `generated_reports` (
	`id` varchar(36) NOT NULL,
	`client_id` varchar(36),
	`type` varchar(50) NOT NULL,
	`format` varchar(10) NOT NULL,
	`filters` json NOT NULL DEFAULT ('{}'),
	`status` varchar(20) NOT NULL DEFAULT 'READY',
	`rows` int NOT NULL DEFAULT 0,
	`file_name` varchar(255) NOT NULL,
	`created_by` varchar(36),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `generated_reports_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `job_attempts` (
	`id` varchar(36) NOT NULL,
	`job_id` varchar(36) NOT NULL,
	`attempt` int NOT NULL,
	`stage` varchar(20) NOT NULL,
	`worker` varchar(255),
	`status` varchar(20) NOT NULL,
	`error` text,
	`duration_ms` int,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `job_attempts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `manual_audit_reviews` (
	`id` varchar(36) NOT NULL,
	`call_id` varchar(36) NOT NULL,
	`audit_id` varchar(36),
	`reviewer_id` varchar(36),
	`reviewer_name` varchar(255),
	`decision` varchar(20) NOT NULL,
	`final_score` double,
	`band` varchar(30),
	`reason` text NOT NULL,
	`overrides` json NOT NULL DEFAULT ('[]'),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `manual_audit_reviews_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `notification_jobs` (
	`id` varchar(36) NOT NULL,
	`alert_id` varchar(36),
	`client_id` varchar(36),
	`kind` varchar(20) NOT NULL DEFAULT 'ALERT',
	`recipient` varchar(255) NOT NULL,
	`cc` json NOT NULL DEFAULT ('[]'),
	`subject` varchar(500) NOT NULL,
	`body` text NOT NULL,
	`status` varchar(20) NOT NULL DEFAULT 'PENDING',
	`attempts` int NOT NULL DEFAULT 0,
	`last_error` text,
	`provider` varchar(100),
	`sent_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `notification_jobs_id` PRIMARY KEY(`id`),
	CONSTRAINT `notif_alert_recipient_uq` UNIQUE(`alert_id`,`recipient`,`kind`)
);
--> statement-breakpoint
CREATE TABLE `notification_logs` (
	`id` varchar(36) NOT NULL,
	`notification_id` varchar(36) NOT NULL,
	`provider` varchar(100),
	`status` varchar(20) NOT NULL,
	`response` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `notification_logs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `processing_jobs` (
	`id` varchar(36) NOT NULL,
	`call_id` varchar(36),
	`client_id` varchar(36),
	`stage` varchar(20) NOT NULL,
	`status` varchar(20) NOT NULL DEFAULT 'pending',
	`priority` int NOT NULL DEFAULT 5,
	`attempts` int NOT NULL DEFAULT 0,
	`max_attempts` int NOT NULL DEFAULT 3,
	`available_at` timestamp NOT NULL DEFAULT (now()),
	`lease_until` timestamp,
	`locked_by` varchar(255),
	`last_error` text,
	`duration_ms` int,
	`started_at` timestamp,
	`completed_at` timestamp,
	`payload` json NOT NULL DEFAULT ('{}'),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `processing_jobs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `prompt_templates` (
	`id` varchar(36) NOT NULL,
	`client_id` varchar(36) NOT NULL,
	`campaign_id` varchar(36),
	`name` varchar(255) NOT NULL,
	`system_instructions` text NOT NULL,
	`business_context` text,
	`audit_instructions` text,
	`compliance_requirements` text,
	`output_language` varchar(50) NOT NULL DEFAULT 'English',
	`version` int NOT NULL DEFAULT 1,
	`status` varchar(20) NOT NULL DEFAULT 'DRAFT',
	`active` boolean NOT NULL DEFAULT false,
	`created_by` varchar(36),
	`updated_by` varchar(36),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `prompt_templates_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `prompt_versions` (
	`id` varchar(36) NOT NULL,
	`prompt_id` varchar(36) NOT NULL,
	`version` int NOT NULL,
	`snapshot` json NOT NULL,
	`note` text,
	`created_by` varchar(36),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `prompt_versions_id` PRIMARY KEY(`id`),
	CONSTRAINT `prompt_versions_uq` UNIQUE(`prompt_id`,`version`)
);
--> statement-breakpoint
CREATE TABLE `system_settings` (
	`key` varchar(64) NOT NULL,
	`value` json NOT NULL DEFAULT ('{}'),
	`updated_by` varchar(36),
	`updated_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `system_settings_key` PRIMARY KEY(`key`)
);
--> statement-breakpoint
CREATE TABLE `transcriptions` (
	`id` varchar(36) NOT NULL,
	`call_id` varchar(36) NOT NULL,
	`stt_call_id` varchar(80),
	`language` varchar(16),
	`transcript` longtext NOT NULL,
	`segments` json NOT NULL DEFAULT ('[]'),
	`vad` json,
	`audio_metrics` json,
	`raw_response` json,
	`word_count` int NOT NULL DEFAULT 0,
	`words_per_minute` double,
	`duration_seconds` double,
	`speech_percentage` double,
	`quality_status` varchar(20) NOT NULL DEFAULT 'RELIABLE',
	`quality_flags` json NOT NULL DEFAULT ('[]'),
	`provider` varchar(80) NOT NULL DEFAULT 'external-stt',
	`model` varchar(80),
	`is_simulated` boolean NOT NULL DEFAULT false,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `transcriptions_id` PRIMARY KEY(`id`),
	CONSTRAINT `transcriptions_call_uq` UNIQUE(`call_id`)
);
--> statement-breakpoint
CREATE TABLE `upload_batches` (
	`id` varchar(36) NOT NULL,
	`client_id` varchar(36) NOT NULL,
	`campaign_id` varchar(36) NOT NULL,
	`file_name` varchar(255) NOT NULL,
	`file_size` int NOT NULL DEFAULT 0,
	`status` varchar(20) NOT NULL DEFAULT 'IMPORTED',
	`total_rows` int NOT NULL DEFAULT 0,
	`imported_rows` int NOT NULL DEFAULT 0,
	`duplicate_rows` int NOT NULL DEFAULT 0,
	`invalid_rows` int NOT NULL DEFAULT 0,
	`mapping` json NOT NULL DEFAULT ('{}'),
	`errors` json NOT NULL DEFAULT ('[]'),
	`idempotency_key` varchar(64),
	`created_by` varchar(36),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `upload_batches_id` PRIMARY KEY(`id`),
	CONSTRAINT `upload_batches_idem_uq` UNIQUE(`client_id`,`idempotency_key`)
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` varchar(36) NOT NULL,
	`email` varchar(255) NOT NULL,
	`name` varchar(255) NOT NULL,
	`password_hash` varchar(255) NOT NULL,
	`role` varchar(30) NOT NULL DEFAULT 'VIEWER',
	`client_id` varchar(36),
	`status` varchar(20) NOT NULL DEFAULT 'ACTIVE',
	`last_login_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()),
	`deleted_at` timestamp,
	CONSTRAINT `users_id` PRIMARY KEY(`id`),
	CONSTRAINT `users_email_uq` UNIQUE(`email`)
);
--> statement-breakpoint
CREATE TABLE `violations` (
	`id` varchar(36) NOT NULL,
	`client_id` varchar(36) NOT NULL,
	`call_id` varchar(36) NOT NULL,
	`audit_id` varchar(36),
	`parameter_id` varchar(36),
	`parameter_name` varchar(255),
	`type` varchar(100) NOT NULL,
	`severity` varchar(20) NOT NULL DEFAULT 'MEDIUM',
	`description` text,
	`evidence` text,
	`start_seconds` double,
	`end_seconds` double,
	`speaker` varchar(30) NOT NULL DEFAULT 'unknown',
	`attribution_confidence` varchar(20) NOT NULL DEFAULT 'low',
	`needs_review` boolean NOT NULL DEFAULT true,
	`verified` boolean NOT NULL DEFAULT false,
	`source` varchar(10) NOT NULL DEFAULT 'AI',
	`status` varchar(20) NOT NULL DEFAULT 'OPEN',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `violations_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `webhook_deliveries` (
	`id` varchar(36) NOT NULL,
	`endpoint_id` varchar(36) NOT NULL,
	`call_id` varchar(36),
	`event` varchar(50) NOT NULL,
	`status` varchar(20) NOT NULL DEFAULT 'PENDING',
	`response_code` int,
	`attempts` int NOT NULL DEFAULT 0,
	`last_error` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `webhook_deliveries_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `webhook_endpoints` (
	`id` varchar(36) NOT NULL,
	`client_id` varchar(36) NOT NULL,
	`url` text NOT NULL,
	`secret` varchar(255) NOT NULL,
	`events` json NOT NULL DEFAULT ('["call.completed","call.failed"]'),
	`enabled` boolean NOT NULL DEFAULT true,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `webhook_endpoints_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `activity_logs` ADD CONSTRAINT `activity_logs_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `activity_logs` ADD CONSTRAINT `activity_logs_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `agents` ADD CONSTRAINT `agents_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `alert_rules` ADD CONSTRAINT `alert_rules_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `alert_rules` ADD CONSTRAINT `alert_rules_campaign_id_campaigns_id_fk` FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `alert_rules` ADD CONSTRAINT `alert_rules_parameter_id_audit_parameters_id_fk` FOREIGN KEY (`parameter_id`) REFERENCES `audit_parameters`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `alerts` ADD CONSTRAINT `alerts_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `alerts` ADD CONSTRAINT `alerts_call_id_calls_id_fk` FOREIGN KEY (`call_id`) REFERENCES `calls`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `alerts` ADD CONSTRAINT `alerts_rule_id_alert_rules_id_fk` FOREIGN KEY (`rule_id`) REFERENCES `alert_rules`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `alerts` ADD CONSTRAINT `alerts_acknowledged_by_users_id_fk` FOREIGN KEY (`acknowledged_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `audit_parameter_results` ADD CONSTRAINT `audit_parameter_results_audit_id_audits_id_fk` FOREIGN KEY (`audit_id`) REFERENCES `audits`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `audit_parameter_results` ADD CONSTRAINT `audit_parameter_results_call_id_calls_id_fk` FOREIGN KEY (`call_id`) REFERENCES `calls`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `audit_parameter_results` ADD CONSTRAINT `audit_parameter_results_parameter_id_audit_parameters_id_fk` FOREIGN KEY (`parameter_id`) REFERENCES `audit_parameters`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `audit_parameters` ADD CONSTRAINT `audit_parameters_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `audits` ADD CONSTRAINT `audits_call_id_calls_id_fk` FOREIGN KEY (`call_id`) REFERENCES `calls`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `audits` ADD CONSTRAINT `audits_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `audits` ADD CONSTRAINT `audits_prompt_id_prompt_templates_id_fk` FOREIGN KEY (`prompt_id`) REFERENCES `prompt_templates`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `calls` ADD CONSTRAINT `calls_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `calls` ADD CONSTRAINT `calls_campaign_id_campaigns_id_fk` FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `calls` ADD CONSTRAINT `calls_batch_id_upload_batches_id_fk` FOREIGN KEY (`batch_id`) REFERENCES `upload_batches`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `campaigns` ADD CONSTRAINT `campaigns_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `client_api_keys` ADD CONSTRAINT `client_api_keys_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `client_api_keys` ADD CONSTRAINT `client_api_keys_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `email_templates` ADD CONSTRAINT `email_templates_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `generated_reports` ADD CONSTRAINT `generated_reports_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `generated_reports` ADD CONSTRAINT `generated_reports_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `job_attempts` ADD CONSTRAINT `job_attempts_job_id_processing_jobs_id_fk` FOREIGN KEY (`job_id`) REFERENCES `processing_jobs`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `manual_audit_reviews` ADD CONSTRAINT `manual_audit_reviews_call_id_calls_id_fk` FOREIGN KEY (`call_id`) REFERENCES `calls`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `manual_audit_reviews` ADD CONSTRAINT `manual_audit_reviews_audit_id_audits_id_fk` FOREIGN KEY (`audit_id`) REFERENCES `audits`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `manual_audit_reviews` ADD CONSTRAINT `manual_audit_reviews_reviewer_id_users_id_fk` FOREIGN KEY (`reviewer_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `notification_jobs` ADD CONSTRAINT `notification_jobs_alert_id_alerts_id_fk` FOREIGN KEY (`alert_id`) REFERENCES `alerts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `notification_jobs` ADD CONSTRAINT `notification_jobs_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `notification_logs` ADD CONSTRAINT `notification_logs_notification_id_notification_jobs_id_fk` FOREIGN KEY (`notification_id`) REFERENCES `notification_jobs`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `processing_jobs` ADD CONSTRAINT `processing_jobs_call_id_calls_id_fk` FOREIGN KEY (`call_id`) REFERENCES `calls`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `processing_jobs` ADD CONSTRAINT `processing_jobs_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `prompt_templates` ADD CONSTRAINT `prompt_templates_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `prompt_templates` ADD CONSTRAINT `prompt_templates_campaign_id_campaigns_id_fk` FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `prompt_templates` ADD CONSTRAINT `prompt_templates_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `prompt_templates` ADD CONSTRAINT `prompt_templates_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `prompt_versions` ADD CONSTRAINT `prompt_versions_prompt_id_prompt_templates_id_fk` FOREIGN KEY (`prompt_id`) REFERENCES `prompt_templates`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `prompt_versions` ADD CONSTRAINT `prompt_versions_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `system_settings` ADD CONSTRAINT `system_settings_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `transcriptions` ADD CONSTRAINT `transcriptions_call_id_calls_id_fk` FOREIGN KEY (`call_id`) REFERENCES `calls`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `upload_batches` ADD CONSTRAINT `upload_batches_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `upload_batches` ADD CONSTRAINT `upload_batches_campaign_id_campaigns_id_fk` FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `upload_batches` ADD CONSTRAINT `upload_batches_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `users` ADD CONSTRAINT `users_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `violations` ADD CONSTRAINT `violations_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `violations` ADD CONSTRAINT `violations_call_id_calls_id_fk` FOREIGN KEY (`call_id`) REFERENCES `calls`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `violations` ADD CONSTRAINT `violations_audit_id_audits_id_fk` FOREIGN KEY (`audit_id`) REFERENCES `audits`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `violations` ADD CONSTRAINT `violations_parameter_id_audit_parameters_id_fk` FOREIGN KEY (`parameter_id`) REFERENCES `audit_parameters`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `webhook_deliveries` ADD CONSTRAINT `webhook_deliveries_endpoint_id_webhook_endpoints_id_fk` FOREIGN KEY (`endpoint_id`) REFERENCES `webhook_endpoints`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `webhook_deliveries` ADD CONSTRAINT `webhook_deliveries_call_id_calls_id_fk` FOREIGN KEY (`call_id`) REFERENCES `calls`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `webhook_endpoints` ADD CONSTRAINT `webhook_endpoints_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `activity_created_idx` ON `activity_logs` (`created_at`);--> statement-breakpoint
CREATE INDEX `activity_client_idx` ON `activity_logs` (`client_id`);--> statement-breakpoint
CREATE INDEX `alert_rules_client_idx` ON `alert_rules` (`client_id`);--> statement-breakpoint
CREATE INDEX `alerts_client_idx` ON `alerts` (`client_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `apr_audit_idx` ON `audit_parameter_results` (`audit_id`);--> statement-breakpoint
CREATE INDEX `apr_call_idx` ON `audit_parameter_results` (`call_id`);--> statement-breakpoint
CREATE INDEX `apr_param_idx` ON `audit_parameter_results` (`parameter_code`);--> statement-breakpoint
CREATE INDEX `audit_params_client_idx` ON `audit_parameters` (`client_id`);--> statement-breakpoint
CREATE INDEX `audits_call_idx` ON `audits` (`call_id`);--> statement-breakpoint
CREATE INDEX `audits_client_idx` ON `audits` (`client_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `calls_client_date_idx` ON `calls` (`client_id`,`call_date`);--> statement-breakpoint
CREATE INDEX `calls_status_idx` ON `calls` (`status`);--> statement-breakpoint
CREATE INDEX `calls_campaign_idx` ON `calls` (`campaign_id`);--> statement-breakpoint
CREATE INDEX `calls_agent_idx` ON `calls` (`client_id`,`agent_id`);--> statement-breakpoint
CREATE INDEX `api_keys_client_idx` ON `client_api_keys` (`client_id`);--> statement-breakpoint
CREATE INDEX `clients_status_idx` ON `clients` (`status`);--> statement-breakpoint
CREATE INDEX `reports_client_idx` ON `generated_reports` (`client_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `job_attempts_job_idx` ON `job_attempts` (`job_id`);--> statement-breakpoint
CREATE INDEX `manual_reviews_call_idx` ON `manual_audit_reviews` (`call_id`);--> statement-breakpoint
CREATE INDEX `notif_status_idx` ON `notification_jobs` (`status`);--> statement-breakpoint
CREATE INDEX `jobs_status_idx` ON `processing_jobs` (`status`,`available_at`);--> statement-breakpoint
CREATE INDEX `jobs_call_idx` ON `processing_jobs` (`call_id`);--> statement-breakpoint
CREATE INDEX `jobs_client_idx` ON `processing_jobs` (`client_id`);--> statement-breakpoint
CREATE INDEX `prompts_client_idx` ON `prompt_templates` (`client_id`);--> statement-breakpoint
CREATE INDEX `upload_batches_client_idx` ON `upload_batches` (`client_id`);--> statement-breakpoint
CREATE INDEX `users_client_idx` ON `users` (`client_id`);--> statement-breakpoint
CREATE INDEX `violations_client_idx` ON `violations` (`client_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `violations_call_idx` ON `violations` (`call_id`);--> statement-breakpoint
CREATE INDEX `webhooks_client_idx` ON `webhook_endpoints` (`client_id`);