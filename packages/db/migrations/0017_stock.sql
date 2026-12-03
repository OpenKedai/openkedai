CREATE TABLE `product_cost_changes` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`outlet_id` text NOT NULL,
	`product_id` text NOT NULL,
	`cost` integer NOT NULL,
	`source` text NOT NULL,
	`event_id` text,
	`staff_id` text NOT NULL,
	`at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `product_cost_changes_product_idx` ON `product_cost_changes` (`product_id`,`at`);--> statement-breakpoint
CREATE TABLE `product_costs` (
	`product_id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`outlet_id` text NOT NULL,
	`cost` integer NOT NULL,
	`updated_at` text NOT NULL,
	`updated_by` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `stock_history` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`outlet_id` text NOT NULL,
	`product_id` text NOT NULL,
	`kind` text NOT NULL,
	`delta` integer NOT NULL,
	`quantity` integer NOT NULL,
	`expected` integer,
	`reason` text,
	`note` text,
	`reference` text,
	`supplier` text,
	`staff_id` text NOT NULL,
	`device_id` text,
	`event_id` text,
	`order_id` text,
	`occurred_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `stock_history_product_idx` ON `stock_history` (`outlet_id`,`product_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `stock_history_order_idx` ON `stock_history` (`order_id`);--> statement-breakpoint
CREATE TABLE `stock_levels` (
	`tenant_id` text NOT NULL,
	`outlet_id` text NOT NULL,
	`product_id` text NOT NULL,
	`on_hand` integer NOT NULL,
	`applied_through` integer NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`outlet_id`, `product_id`)
);
--> statement-breakpoint
CREATE TABLE `stock_take_lines` (
	`take_id` text NOT NULL,
	`tenant_id` text NOT NULL,
	`outlet_id` text NOT NULL,
	`product_id` text NOT NULL,
	`counted` integer NOT NULL,
	`expected` integer NOT NULL,
	`counted_at` text NOT NULL,
	`staff_id` text NOT NULL,
	PRIMARY KEY(`take_id`, `product_id`)
);
--> statement-breakpoint
ALTER TABLE `outlets` ADD `warn_out_of_stock` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `outlets` ADD `stock_role` text DEFAULT 'manager' NOT NULL;--> statement-breakpoint
ALTER TABLE `products` ADD `track_stock` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `products` ADD `low_stock` integer;--> statement-breakpoint
ALTER TABLE `products` ADD `parent_id` text;--> statement-breakpoint
ALTER TABLE `products` ADD `variant_label` text;--> statement-breakpoint
CREATE INDEX `products_parent_idx` ON `products` (`parent_id`);