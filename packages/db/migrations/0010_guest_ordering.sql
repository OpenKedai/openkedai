CREATE TABLE `guest_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`outlet_id` text NOT NULL,
	`party_id` text NOT NULL,
	`table_id` text NOT NULL,
	`status` text NOT NULL,
	`lines` text NOT NULL,
	`total` integer NOT NULL,
	`created_at` text NOT NULL,
	`decided_at` text,
	`decided_by` text,
	`order_id` text,
	`line_ids` text,
	`auto` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE INDEX `guest_requests_party_idx` ON `guest_requests` (`tenant_id`,`party_id`);--> statement-breakpoint
CREATE INDEX `guest_requests_status_idx` ON `guest_requests` (`tenant_id`,`status`);--> statement-breakpoint
CREATE TABLE `guest_settings` (
	`tenant_id` text NOT NULL,
	`outlet_id` text NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`paused` integer DEFAULT false NOT NULL,
	`auto_accept` integer DEFAULT false NOT NULL,
	`open_tables_only` integer DEFAULT false NOT NULL,
	`show_bill` integer DEFAULT false NOT NULL,
	`codes` text DEFAULT 'table' NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`tenant_id`, `outlet_id`)
);
--> statement-breakpoint
CREATE TABLE `parties` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`outlet_id` text NOT NULL,
	`table_id` text,
	`status` text NOT NULL,
	`source` text NOT NULL,
	`order_ids` text DEFAULT '[]' NOT NULL,
	`opened_at` text NOT NULL,
	`last_activity_at` text NOT NULL,
	`closed_at` text
);
--> statement-breakpoint
CREATE INDEX `parties_table_idx` ON `parties` (`tenant_id`,`table_id`,`status`);