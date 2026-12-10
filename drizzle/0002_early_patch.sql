CREATE TABLE `budget_line` (
	`id` text PRIMARY KEY NOT NULL,
	`space_id` text NOT NULL,
	`category_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`schedule` text NOT NULL,
	`status` text DEFAULT 'activa' NOT NULL,
	`system_key` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`space_id`) REFERENCES `space`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `category`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `budget_line_space_idx` ON `budget_line` (`space_id`);--> statement-breakpoint
CREATE INDEX `budget_line_category_idx` ON `budget_line` (`category_id`);--> statement-breakpoint
CREATE TABLE `budget_line_amount` (
	`id` text PRIMARY KEY NOT NULL,
	`budget_line_id` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`effective_from` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`budget_line_id`) REFERENCES `budget_line`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "budget_line_amount_non_negative" CHECK("budget_line_amount"."amount_cents" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `budget_line_amount_line_date` ON `budget_line_amount` (`budget_line_id`,`effective_from`);--> statement-breakpoint
CREATE TABLE `category` (
	`id` text PRIMARY KEY NOT NULL,
	`space_id` text NOT NULL,
	`name` text NOT NULL,
	`section` text NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`space_id`) REFERENCES `space`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `category_space_idx` ON `category` (`space_id`);--> statement-breakpoint
CREATE TABLE `movement` (
	`id` text PRIMARY KEY NOT NULL,
	`space_id` text NOT NULL,
	`date` text NOT NULL,
	`budget_line_id` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`type` text NOT NULL,
	`payment_method_id` text,
	`description` text,
	`notes` text,
	`created_by` text NOT NULL,
	`refund_of_id` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`space_id`) REFERENCES `space`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`budget_line_id`) REFERENCES `budget_line`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`payment_method_id`) REFERENCES `payment_method`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`refund_of_id`) REFERENCES `movement`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "movement_amount_positive" CHECK("movement"."amount_cents" > 0)
);
--> statement-breakpoint
CREATE INDEX `movement_space_date_idx` ON `movement` (`space_id`,`date`);--> statement-breakpoint
CREATE INDEX `movement_budget_line_idx` ON `movement` (`budget_line_id`);--> statement-breakpoint
CREATE TABLE `payment_method` (
	`id` text PRIMARY KEY NOT NULL,
	`space_id` text NOT NULL,
	`owner_user_id` text,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`cut_day` integer,
	`due_day` integer,
	`credit_limit_cents` integer,
	`ideal_cap_cents` integer,
	`shared` integer DEFAULT false NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`space_id`) REFERENCES `space`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "payment_method_cut_day" CHECK("payment_method"."cut_day" is null or "payment_method"."cut_day" between 1 and 31),
	CONSTRAINT "payment_method_due_day" CHECK("payment_method"."due_day" is null or "payment_method"."due_day" between 1 and 31)
);
--> statement-breakpoint
CREATE INDEX `payment_method_space_idx` ON `payment_method` (`space_id`);