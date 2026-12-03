ALTER TABLE `events` ADD `shift_id` text;--> statement-breakpoint
CREATE INDEX `events_shift_id_idx` ON `events` (`shift_id`);--> statement-breakpoint
ALTER TABLE `outlets` ADD `shift_blind_close` integer DEFAULT false NOT NULL;