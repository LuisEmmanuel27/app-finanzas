CREATE TABLE `period_override` (
	`id` text PRIMARY KEY NOT NULL,
	`budget_line_id` text NOT NULL,
	`period_key` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`budget_line_id`) REFERENCES `budget_line`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "period_override_non_negative" CHECK("period_override"."amount_cents" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `period_override_line_period` ON `period_override` (`budget_line_id`,`period_key`);