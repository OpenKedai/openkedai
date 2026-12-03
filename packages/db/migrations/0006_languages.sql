ALTER TABLE `outlets` ADD `receipt_language` text DEFAULT 'en' NOT NULL;--> statement-breakpoint
ALTER TABLE `outlets` ADD `receipt_second_language` text;--> statement-breakpoint
ALTER TABLE `outlets` ADD `kitchen_language` text;