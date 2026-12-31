CREATE TABLE `revoked_sessions` (
	`id` varchar(64) NOT NULL,
	`expires_at` datetime NOT NULL,
	CONSTRAINT `revoked_sessions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `revoked_sessions_expires_idx` ON `revoked_sessions` (`expires_at`);