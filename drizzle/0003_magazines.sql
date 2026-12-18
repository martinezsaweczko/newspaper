CREATE TABLE `magazine_titles` (
	`slug` varchar(160) NOT NULL,
	`name` varchar(200) NOT NULL,
	`adult` boolean,
	`source` enum('ai','admin'),
	`ai_adult` boolean,
	`ai_confidence` int,
	`ai_reason` varchar(500),
	`ai_error` varchar(300),
	`ai_checked_at` datetime,
	`reviewed_by` int,
	`reviewed_by_local` varchar(64),
	`reviewed_at` datetime,
	`created_at` datetime NOT NULL,
	CONSTRAINT `magazine_titles_slug` PRIMARY KEY(`slug`)
);
--> statement-breakpoint
ALTER TABLE `reading_events` ADD `collection` enum('newspaper','magazine') DEFAULT 'newspaper' NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `adult_allowed` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `magazine_titles` ADD CONSTRAINT `magazine_titles_reviewed_by_users_id_fk` FOREIGN KEY (`reviewed_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `magazine_titles_adult_idx` ON `magazine_titles` (`adult`);