CREATE TABLE `debt` (
	`budget_line_id` text PRIMARY KEY NOT NULL,
	`creditor` text,
	`total_cents` integer NOT NULL,
	`origin` text DEFAULT 'prestamo' NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`budget_line_id`) REFERENCES `budget_line`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "debt_total_positive" CHECK("debt"."total_cents" > 0)
);
