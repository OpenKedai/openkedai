CREATE TABLE `payment_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`outlet_id` text NOT NULL,
	`device_id` text NOT NULL,
	`staff_id` text NOT NULL,
	`order_id` text NOT NULL,
	`part_id` text,
	`tender_id` text NOT NULL,
	`tender_name` text NOT NULL,
	`method` text NOT NULL,
	`amount` integer NOT NULL,
	`shift_id` text,
	`state` text NOT NULL,
	`outcome` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `payment_attempts_state_idx` ON `payment_attempts` (`state`);--> statement-breakpoint
CREATE INDEX `payment_attempts_order_idx` ON `payment_attempts` (`order_id`);--> statement-breakpoint
CREATE TABLE `tenders` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`outlet_id` text NOT NULL,
	`name` text NOT NULL,
	`method` text NOT NULL,
	`reference` text DEFAULT 'none' NOT NULL,
	`last4` text DEFAULT 'none' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` text NOT NULL,
	`archived_at` text
);
--> statement-breakpoint
CREATE INDEX `tenders_outlet_idx` ON `tenders` (`tenant_id`,`outlet_id`);