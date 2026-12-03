CREATE TABLE `kitchen_stations` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`outlet_id` text NOT NULL,
	`name` text NOT NULL,
	`category_ids` text DEFAULT '[]' NOT NULL,
	`warn_minutes` integer DEFAULT 10 NOT NULL,
	`late_minutes` integer DEFAULT 20 NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` text NOT NULL,
	`archived_at` text
);
--> statement-breakpoint
CREATE INDEX `kitchen_stations_outlet_idx` ON `kitchen_stations` (`tenant_id`,`outlet_id`);