CREATE TABLE `events` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`id` text NOT NULL,
	`type` text NOT NULL,
	`schema_version` integer NOT NULL,
	`tenant_id` text NOT NULL,
	`outlet_id` text NOT NULL,
	`device_id` text NOT NULL,
	`staff_id` text NOT NULL,
	`order_id` text,
	`device_seq` integer NOT NULL,
	`occurred_at` text NOT NULL,
	`received_at` text,
	`payload` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `events_id_unique` ON `events` (`id`);--> statement-breakpoint
CREATE INDEX `events_order_id_idx` ON `events` (`order_id`);--> statement-breakpoint
CREATE INDEX `events_device_seq_idx` ON `events` (`device_id`,`device_seq`);