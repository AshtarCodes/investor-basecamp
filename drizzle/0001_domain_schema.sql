CREATE TABLE `loss_threshold` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`portfolio_id` text NOT NULL,
	`underlying` text,
	`unit` text NOT NULL,
	`value` real NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolio`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `loss_threshold_userId_idx` ON `loss_threshold` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `loss_threshold_portfolio_underlying_unique` ON `loss_threshold` (`portfolio_id`,`underlying`);--> statement-breakpoint
CREATE UNIQUE INDEX `loss_threshold_portfolio_whole_unique` ON `loss_threshold` (`portfolio_id`) WHERE "loss_threshold"."underlying" is null;--> statement-breakpoint
CREATE TABLE `portfolio` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`source_portfolio_id` text,
	`schwab_account_hash` text,
	`cash` real DEFAULT 0 NOT NULL,
	`last_synced_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_portfolio_id`) REFERENCES `portfolio`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "portfolio_account_hash_only_on_accounts" CHECK(("portfolio"."kind" = 'account') = ("portfolio"."schwab_account_hash" is not null))
);
--> statement-breakpoint
CREATE INDEX `portfolio_userId_idx` ON `portfolio` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `portfolio_user_account_hash_unique` ON `portfolio` (`user_id`,`schwab_account_hash`);--> statement-breakpoint
CREATE TABLE `position` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`portfolio_id` text NOT NULL,
	`instrument` text NOT NULL,
	`underlying` text NOT NULL,
	`asset_type` text NOT NULL,
	`schwab_asset_type` text,
	`quantity` real NOT NULL,
	`multiplier` real DEFAULT 1 NOT NULL,
	`total_cost` real NOT NULL,
	`hypothetical` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolio`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `position_userId_idx` ON `position` (`user_id`);--> statement-breakpoint
CREATE INDEX `position_portfolioId_idx` ON `position` (`portfolio_id`);--> statement-breakpoint
CREATE TABLE `scenario` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`portfolio_id` text NOT NULL,
	`name` text NOT NULL,
	`spy_moves` text NOT NULL,
	`iv_shifts` text NOT NULL,
	`iv_shift_mode` text NOT NULL,
	`days_forward` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolio`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `scenario_userId_idx` ON `scenario` (`user_id`);--> statement-breakpoint
CREATE INDEX `scenario_portfolioId_idx` ON `scenario` (`portfolio_id`);--> statement-breakpoint
CREATE TABLE `scenario_beta_override` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`scenario_id` text NOT NULL,
	`underlying` text NOT NULL,
	`beta` real NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`scenario_id`) REFERENCES `scenario`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `scenario_beta_override_userId_idx` ON `scenario_beta_override` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `scenario_beta_override_scenario_underlying_unique` ON `scenario_beta_override` (`scenario_id`,`underlying`);--> statement-breakpoint
CREATE TABLE `setting` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`scope` text NOT NULL,
	`portfolio_id` text,
	`underlying` text,
	`key` text NOT NULL,
	`value` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolio`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "setting_scope_matches_target" CHECK(("setting"."scope" = 'global' and "setting"."portfolio_id" is null and "setting"."underlying" is null)
        or ("setting"."scope" = 'portfolio' and "setting"."portfolio_id" is not null and "setting"."underlying" is null)
        or ("setting"."scope" = 'underlying' and "setting"."portfolio_id" is null and "setting"."underlying" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `setting_global_unique` ON `setting` (`user_id`,`key`) WHERE "setting"."scope" = 'global';--> statement-breakpoint
CREATE UNIQUE INDEX `setting_portfolio_unique` ON `setting` (`portfolio_id`,`key`) WHERE "setting"."scope" = 'portfolio';--> statement-breakpoint
CREATE UNIQUE INDEX `setting_underlying_unique` ON `setting` (`user_id`,`underlying`,`key`) WHERE "setting"."scope" = 'underlying';--> statement-breakpoint
CREATE TABLE `snapshot` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`portfolio_id` text NOT NULL,
	`taken_at` integer NOT NULL,
	`net_liquidation_value` real NOT NULL,
	`cash` real NOT NULL,
	`schwab_equity` real,
	`maintenance_requirement` real,
	`maintenance_call` real,
	`is_in_call` integer,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolio`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `snapshot_userId_idx` ON `snapshot` (`user_id`);--> statement-breakpoint
CREATE INDEX `snapshot_portfolio_takenAt_idx` ON `snapshot` (`portfolio_id`,`taken_at`);--> statement-breakpoint
CREATE TABLE `underlying_beta` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`symbol` text NOT NULL,
	`lookback` text NOT NULL,
	`beta` real NOT NULL,
	`fallback` text,
	`computed_on` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `underlying_beta_user_symbol_lookback_unique` ON `underlying_beta` (`user_id`,`symbol`,`lookback`);