-- CreateTable
CREATE TABLE `users` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `email` VARCHAR(254) NOT NULL,
    `google_sub` VARCHAR(64) NULL,
    `name` VARCHAR(191) NOT NULL,
    `role` ENUM('admin', 'manager', 'producer', 'lead', 'mis', 'viewer') NOT NULL DEFAULT 'viewer',
    `status` ENUM('invited', 'active', 'disabled') NOT NULL DEFAULT 'invited',
    `resource_id` VARCHAR(96) NULL,
    `last_login_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `created_by` INTEGER NULL,
    `updated_at` DATETIME(3) NOT NULL,
    `updated_by` INTEGER NULL,

    UNIQUE INDEX `users_email_key`(`email`),
    UNIQUE INDEX `users_google_sub_key`(`google_sub`),
    INDEX `users_resource_id_idx`(`resource_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sessions` (
    `sid` VARCHAR(128) NOT NULL,
    `user_id` INTEGER NOT NULL,
    `data` JSON NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `last_seen_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `ip` VARCHAR(64) NULL,
    `user_agent` VARCHAR(255) NULL,

    INDEX `sessions_user_id_idx`(`user_id`),
    INDEX `sessions_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`sid`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_preferences` (
    `user_id` INTEGER NOT NULL,
    `working_date` DATE NULL,
    `theme` VARCHAR(16) NULL,
    `sound` BOOLEAN NOT NULL DEFAULT false,
    `chart_style` VARCHAR(32) NULL,
    `prefs` JSON NULL,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `report_access` (
    `user_id` INTEGER NOT NULL,
    `is_owner` BOOLEAN NOT NULL DEFAULT false,
    `granted_by` INTEGER NULL,
    `granted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `rate_limits` (
    `key` VARCHAR(191) NOT NULL,
    `count` INTEGER NOT NULL,
    `reset_at` DATETIME(3) NOT NULL,

    INDEX `rate_limits_reset_at_idx`(`reset_at`),
    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `clients` (
    `id` VARCHAR(96) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `code` VARCHAR(32) NULL,
    `color` CHAR(7) NOT NULL,
    `notes` TEXT NULL,
    `src` ENUM('mis', 'manual') NOT NULL DEFAULT 'manual',
    `archived_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `created_by` VARCHAR(191) NULL,
    `updated_at` DATETIME(3) NOT NULL,
    `updated_by` VARCHAR(191) NULL,

    INDEX `clients_name_idx`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `resources` (
    `id` VARCHAR(96) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `aliases` JSON NOT NULL,
    `emp_id` VARCHAR(32) NULL,
    `dept` VARCHAR(64) NULL,
    `primary_skill` VARCHAR(128) NULL,
    `secondary` JSON NOT NULL,
    `software` JSON NOT NULL,
    `proficiency` JSON NOT NULL,
    `level` VARCHAR(64) NULL,
    `source_level` VARCHAR(64) NULL,
    `designation` VARCHAR(128) NULL,
    `joining` DATE NULL,
    `exit_date` DATE NULL,
    `status` ENUM('Active', 'Upcoming', 'Inactive') NOT NULL DEFAULT 'Active',
    `inactive_by` VARCHAR(16) NULL,
    `src` ENUM('mis', 'manual') NOT NULL DEFAULT 'manual',
    `edited` JSON NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 0,
    `alloc_version` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `created_by` VARCHAR(191) NULL,
    `updated_at` DATETIME(3) NOT NULL,
    `updated_by` VARCHAR(191) NULL,

    INDEX `resources_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `projects` (
    `id` VARCHAR(96) NOT NULL,
    `match_key` VARCHAR(191) NULL,
    `name` VARCHAR(191) NOT NULL,
    `client_id` VARCHAR(96) NOT NULL,
    `producer` VARCHAR(191) NULL,
    `producer_user_id` INTEGER NULL,
    `start_date` DATE NULL,
    `end_date` DATE NULL,
    `status` ENUM('Active', 'Starting soon', 'On hold', 'Completed', 'Closed') NOT NULL DEFAULT 'Active',
    `priority` ENUM('High', 'Normal', 'Low') NOT NULL DEFAULT 'Normal',
    `headcount` INTEGER NULL,
    `color` CHAR(7) NULL,
    `notes` TEXT NULL,
    `src` ENUM('mis', 'manual') NOT NULL DEFAULT 'manual',
    `in_producer_list` BOOLEAN NULL,
    `in_lead_list` BOOLEAN NULL,
    `producer_block` INTEGER NULL,
    `closed_by` VARCHAR(16) NULL,
    `closed_at` DATETIME(3) NULL,
    `edited` JSON NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `created_by` VARCHAR(191) NULL,
    `updated_at` DATETIME(3) NOT NULL,
    `updated_by` VARCHAR(191) NULL,

    UNIQUE INDEX `projects_match_key_key`(`match_key`),
    INDEX `projects_client_id_idx`(`client_id`),
    INDEX `projects_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `project_owners` (
    `project_id` VARCHAR(96) NOT NULL,
    `role` ENUM('co_producer', 'lead') NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `discipline` ENUM('', 'Static Art', 'Animation') NOT NULL DEFAULT '',
    `user_id` INTEGER NULL,
    `position` INTEGER NOT NULL DEFAULT 0,

    INDEX `project_owners_name_idx`(`name`),
    PRIMARY KEY (`project_id`, `role`, `name`, `discipline`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `allocations` (
    `id` VARCHAR(96) NOT NULL,
    `resource_id` VARCHAR(96) NOT NULL,
    `s` DATE NOT NULL,
    `e` DATE NOT NULL,
    `t` ENUM('client', 'internal', 'training', 'leave', 'idle') NOT NULL,
    `client_id` VARCHAR(96) NULL,
    `project_id` VARCHAR(96) NULL,
    `auto_mapped` BOOLEAN NOT NULL DEFAULT false,
    `label` VARCHAR(191) NULL,
    `leave_type` VARCHAR(64) NULL,
    `note` VARCHAR(500) NULL,
    `pct` TINYINT NOT NULL DEFAULT 100,
    `src` ENUM('mis', 'manual') NOT NULL DEFAULT 'manual',
    `seq` INTEGER NOT NULL DEFAULT 0,
    `override_by` INTEGER NULL,
    `override_at` DATETIME(3) NULL,
    `override_reason` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `created_by` VARCHAR(191) NULL,
    `updated_at` DATETIME(3) NOT NULL,
    `updated_by` VARCHAR(191) NULL,

    INDEX `allocations_resource_id_seq_idx`(`resource_id`, `seq`),
    INDEX `allocations_resource_id_s_e_idx`(`resource_id`, `s`, `e`),
    INDEX `allocations_project_id_idx`(`project_id`),
    INDEX `allocations_client_id_idx`(`client_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `holidays` (
    `d` DATE NOT NULL,
    `label` VARCHAR(191) NOT NULL,
    `detected` BOOLEAN NOT NULL DEFAULT false,
    `version` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `created_by` VARCHAR(191) NULL,
    `updated_at` DATETIME(3) NOT NULL,
    `updated_by` VARCHAR(191) NULL,

    PRIMARY KEY (`d`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `settings` (
    `key` VARCHAR(64) NOT NULL,
    `value` JSON NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 0,
    `updated_at` DATETIME(3) NOT NULL,
    `updated_by` VARCHAR(191) NULL,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `imports` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `as_of` DATE NULL,
    `planner_name` VARCHAR(255) NULL,
    `planner_bytes` INTEGER NULL,
    `planner_sha256` CHAR(64) NULL,
    `running_name` VARCHAR(255) NULL,
    `running_bytes` INTEGER NULL,
    `running_sha256` CHAR(64) NULL,
    `status` ENUM('uploaded', 'previewed', 'applied', 'discarded', 'failed') NOT NULL DEFAULT 'uploaded',
    `counts` JSON NULL,
    `validation_errors` JSON NULL,
    `preview` JSON NULL,
    `decisions` JSON NULL,
    `error` VARCHAR(1000) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `created_by` INTEGER NULL,
    `applied_at` DATETIME(3) NULL,
    `applied_by` INTEGER NULL,

    INDEX `imports_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `snapshots` (
    `id` DATE NOT NULL,
    `import_id` INTEGER NULL,
    `data` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `activity_log` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `user_id` INTEGER NULL,
    `by_name` VARCHAR(191) NOT NULL,
    `action` VARCHAR(64) NOT NULL,
    `target` VARCHAR(255) NULL,
    `entity_type` VARCHAR(32) NULL,
    `entity_id` VARCHAR(96) NULL,
    `old_value` TEXT NULL,
    `new_value` TEXT NULL,
    `reason` VARCHAR(500) NULL,
    `request_id` VARCHAR(64) NULL,

    INDEX `activity_log_at_idx`(`at`),
    INDEX `activity_log_entity_type_entity_id_idx`(`entity_type`, `entity_id`),
    INDEX `activity_log_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `meta` (
    `key` VARCHAR(64) NOT NULL,
    `value` VARCHAR(255) NOT NULL,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `users` ADD CONSTRAINT `users_resource_id_fkey` FOREIGN KEY (`resource_id`) REFERENCES `resources`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_preferences` ADD CONSTRAINT `user_preferences_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `report_access` ADD CONSTRAINT `report_access_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `projects` ADD CONSTRAINT `projects_client_id_fkey` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `project_owners` ADD CONSTRAINT `project_owners_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `allocations` ADD CONSTRAINT `allocations_resource_id_fkey` FOREIGN KEY (`resource_id`) REFERENCES `resources`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `allocations` ADD CONSTRAINT `allocations_client_id_fkey` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `allocations` ADD CONSTRAINT `allocations_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `snapshots` ADD CONSTRAINT `snapshots_import_id_fkey` FOREIGN KEY (`import_id`) REFERENCES `imports`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------------------
-- Hand-written section (Prisma does not model CHECK constraints). Requires MariaDB >= 10.2.1.
-- ---------------------------------------------------------------------------------------------------------

-- Booking ranges: valid dates, sensible percentage, client bookings name a client (handoff schema.sql).
ALTER TABLE `allocations`
    ADD CONSTRAINT `allocations_dates_chk` CHECK (`e` >= `s`),
    ADD CONSTRAINT `allocations_pct_chk` CHECK (`pct` BETWEEN 1 AND 100),
    ADD CONSTRAINT `allocations_client_chk` CHECK (`t` <> 'client' OR `client_id` IS NOT NULL),
    ADD CONSTRAINT `allocations_override_chk` CHECK (`override_at` IS NULL OR (`override_by` IS NOT NULL AND `override_reason` IS NOT NULL));

-- Colours are #RRGGBB.
ALTER TABLE `clients` ADD CONSTRAINT `clients_color_chk` CHECK (`color` REGEXP '^#[0-9A-Fa-f]{6}$');
ALTER TABLE `projects` ADD CONSTRAINT `projects_color_chk` CHECK (`color` IS NULL OR `color` REGEXP '^#[0-9A-Fa-f]{6}$');
ALTER TABLE `projects` ADD CONSTRAINT `projects_headcount_chk` CHECK (`headcount` IS NULL OR `headcount` >= 0);
ALTER TABLE `projects` ADD CONSTRAINT `projects_dates_chk` CHECK (`start_date` IS NULL OR `end_date` IS NULL OR `end_date` >= `start_date`);
ALTER TABLE `resources` ADD CONSTRAINT `resources_dates_chk` CHECK (`joining` IS NULL OR `exit_date` IS NULL OR `exit_date` >= `joining`);

-- Runtime metadata: global data version used for live refresh.
INSERT INTO `meta` (`key`, `value`) VALUES ('data_version', '0');
