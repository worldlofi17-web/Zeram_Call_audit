ALTER TABLE `clients` ADD `min_audio_duration_seconds` int DEFAULT 15 NOT NULL;--> statement-breakpoint
ALTER TABLE `clients` ADD `min_speech_duration_seconds` int DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE `clients` ADD `min_transcript_words` int DEFAULT 15 NOT NULL;--> statement-breakpoint
ALTER TABLE `clients` ADD `min_audit_coverage_percent` int DEFAULT 70 NOT NULL;--> statement-breakpoint
ALTER TABLE `clients` ADD `skip_gemini_for_ineligible` boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `clients` ADD `save_transcription_for_skipped` boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `min_audio_duration_seconds` int;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `min_speech_duration_seconds` int;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `min_transcript_words` int;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `min_audit_coverage_percent` int;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `skip_gemini_for_ineligible` boolean;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `save_transcription_for_skipped` boolean;--> statement-breakpoint
ALTER TABLE `calls` ADD `audit_reason` varchar(80);
