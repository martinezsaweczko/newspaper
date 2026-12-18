CREATE TABLE `magazine_files` (
	`path` varchar(512) NOT NULL,
	`size` bigint NOT NULL,
	`mtime_ms` bigint NOT NULL,
	`title` varchar(160),
	`issue_date` varchar(10),
	`period` enum('day','month'),
	`ai_error` varchar(300),
	`checked_at` datetime NOT NULL,
	CONSTRAINT `magazine_files_path` PRIMARY KEY(`path`)
);
