CREATE TABLE `saving_goal` (
	`budget_line_id` text PRIMARY KEY NOT NULL,
	`target_cents` integer,
	`target_date` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`budget_line_id`) REFERENCES `budget_line`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "saving_goal_target_positive" CHECK("saving_goal"."target_cents" is null or "saving_goal"."target_cents" > 0)
);
