ALTER TABLE `outlets` ADD `scale_barcodes` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `products` ADD `unit` text;--> statement-breakpoint
ALTER TABLE `products` ADD `tare` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `products` ADD `scale_code` integer;--> statement-breakpoint
CREATE INDEX `products_scale_code_idx` ON `products` (`outlet_id`,`scale_code`);