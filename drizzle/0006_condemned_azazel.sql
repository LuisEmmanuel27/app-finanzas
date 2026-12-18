CREATE TABLE `installment_plan` (
	`id` text PRIMARY KEY NOT NULL,
	`movement_id` text NOT NULL,
	`months` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`movement_id`) REFERENCES `movement`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "installment_plan_months" CHECK("installment_plan"."months" between 2 and 48)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `installment_plan_movement_id_unique` ON `installment_plan` (`movement_id`);