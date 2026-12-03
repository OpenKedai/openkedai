CREATE TABLE `product_barcodes` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`outlet_id` text NOT NULL,
	`product_id` text NOT NULL,
	`code` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` text NOT NULL,
	`archived_at` text,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `product_barcodes_code_idx` ON `product_barcodes` (`outlet_id`,`code`);--> statement-breakpoint
CREATE INDEX `product_barcodes_product_idx` ON `product_barcodes` (`product_id`);--> statement-breakpoint
ALTER TABLE `outlets` ADD `register_mode` text DEFAULT 'restaurant' NOT NULL;--> statement-breakpoint
ALTER TABLE `outlets` ADD `open_price_role` text DEFAULT 'cashier' NOT NULL;--> statement-breakpoint
ALTER TABLE `products` ADD `sku` text;--> statement-breakpoint
ALTER TABLE `products` ADD `open_price` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `products_sku_idx` ON `products` (`outlet_id`,`sku`);