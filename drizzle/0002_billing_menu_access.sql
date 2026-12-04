ALTER TABLE `users` ADD `menu_access` json;
--> statement-breakpoint
ALTER TABLE `clients` ADD `balance_amount` decimal(12,2) NOT NULL DEFAULT '0.00';
--> statement-breakpoint
ALTER TABLE `clients` ADD `currency` varchar(10) NOT NULL DEFAULT 'INR';
--> statement-breakpoint
ALTER TABLE `clients` ADD `cost_per_successful_audit` decimal(12,2) NOT NULL DEFAULT '0.00';
--> statement-breakpoint
ALTER TABLE `calls` ADD `cost_amount` decimal(12,2);
--> statement-breakpoint
CREATE TABLE `call_cost_ledger` (
	`id` varchar(36) NOT NULL,
	`client_id` varchar(36) NOT NULL,
	`call_id` varchar(36),
	`audit_id` varchar(36),
	`amount` decimal(12,2) NOT NULL,
	`currency` varchar(10) NOT NULL DEFAULT 'INR',
	`entry_type` varchar(20) NOT NULL,
	`reason` varchar(255) NOT NULL,
	`balance_after` decimal(12,2) NOT NULL,
	`created_by` varchar(36),
	`metadata` json NOT NULL DEFAULT ('{}'),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `call_cost_ledger_id` PRIMARY KEY(`id`),
	CONSTRAINT `call_cost_ledger_call_uq` UNIQUE(`call_id`)
);
--> statement-breakpoint
CREATE INDEX `call_cost_ledger_client_idx` ON `call_cost_ledger` (`client_id`,`created_at`);
--> statement-breakpoint
ALTER TABLE `call_cost_ledger` ADD CONSTRAINT `call_cost_ledger_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `call_cost_ledger` ADD CONSTRAINT `call_cost_ledger_call_id_calls_id_fk` FOREIGN KEY (`call_id`) REFERENCES `calls`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `call_cost_ledger` ADD CONSTRAINT `call_cost_ledger_audit_id_audits_id_fk` FOREIGN KEY (`audit_id`) REFERENCES `audits`(`id`) ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `call_cost_ledger` ADD CONSTRAINT `call_cost_ledger_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;
