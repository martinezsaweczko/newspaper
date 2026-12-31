ALTER TABLE `magazine_files` ADD `titled_at` datetime;--> statement-breakpoint
ALTER TABLE `magazine_files` ADD `adult` boolean;--> statement-breakpoint
ALTER TABLE `magazine_files` ADD `adult_confidence` int;--> statement-breakpoint
ALTER TABLE `magazine_files` ADD `adult_reason` varchar(500);--> statement-breakpoint
ALTER TABLE `magazine_files` ADD `adult_error` varchar(300);--> statement-breakpoint
ALTER TABLE `magazine_files` ADD `adult_checked_at` datetime;