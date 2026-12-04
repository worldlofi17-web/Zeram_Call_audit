ALTER TABLE `calls` ADD `recording_url_hash` varchar(64);--> statement-breakpoint
ALTER TABLE `calls` ADD CONSTRAINT `calls_client_url_uq` UNIQUE(`client_id`,`recording_url_hash`);