CREATE TABLE `organizations` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`business_profile` text,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` text NOT NULL,
	`archived_at` text
);
--> statement-breakpoint
ALTER TABLE `outlets` ADD `organization_id` text;--> statement-breakpoint
-- ADR 0033: each tenant's outlets get one organization, which takes the tenant's id (so a device
-- and its hub make the same row) and the business profile an outlet already had.
INSERT INTO `organizations` (`id`, `tenant_id`, `business_profile`, `version`, `updated_at`)
SELECT `tenant_id`, `tenant_id`, (
  SELECT `business_profile` FROM `outlets` AS `other`
  WHERE `other`.`tenant_id` = `outlets`.`tenant_id` AND `other`.`business_profile` IS NOT NULL
  ORDER BY `other`.`id` LIMIT 1
), 1, MAX(`updated_at`)
FROM `outlets` GROUP BY `tenant_id`;--> statement-breakpoint
UPDATE `outlets` SET `organization_id` = `tenant_id`;