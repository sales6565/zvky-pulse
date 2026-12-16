-- AlterTable
ALTER TABLE `clients` ADD COLUMN `archived_by` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `projects` ADD COLUMN `archived_at` DATETIME(3) NULL,
    ADD COLUMN `archived_by` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `resources` ADD COLUMN `emp_id_temp` BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE `resource_emp_ids` (
    `emp_id` VARCHAR(32) NOT NULL,
    `resource_id` VARCHAR(96) NOT NULL,
    `kind` ENUM('official', 'temporary') NOT NULL,
    `assigned_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `assigned_by` VARCHAR(191) NULL,
    `retired_at` DATETIME(3) NULL,

    INDEX `resource_emp_ids_resource_id_idx`(`resource_id`),
    PRIMARY KEY (`emp_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `teams` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(64) NOT NULL,
    `kind` ENUM('department', 'custom') NOT NULL DEFAULT 'department',
    `archived_at` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `teams_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `team_members` (
    `team_id` INTEGER NOT NULL,
    `resource_id` VARCHAR(96) NOT NULL,
    `added_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `team_members_resource_id_idx`(`resource_id`),
    PRIMARY KEY (`team_id`, `resource_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `resources_emp_id_key` ON `resources`(`emp_id`);

-- AddForeignKey
ALTER TABLE `resource_emp_ids` ADD CONSTRAINT `resource_emp_ids_resource_id_fkey` FOREIGN KEY (`resource_id`) REFERENCES `resources`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `team_members` ADD CONSTRAINT `team_members_team_id_fkey` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `team_members` ADD CONSTRAINT `team_members_resource_id_fkey` FOREIGN KEY (`resource_id`) REFERENCES `resources`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- ---------------------------------------------------------------------------------------------------------
-- Hand-written section (not modelled by Prisma). Forward-only; safe on an empty or populated database.

-- Employee IDs are never empty strings (NULL = not assigned); the register keeps every ID ever assigned (B-24).
UPDATE `resources` SET `emp_id` = NULL WHERE `emp_id` = '';
ALTER TABLE `resources` ADD CONSTRAINT `resources_emp_id_chk` CHECK (`emp_id` IS NULL OR CHAR_LENGTH(TRIM(`emp_id`)) > 0);
INSERT INTO `resource_emp_ids` (`emp_id`, `resource_id`, `kind`, `assigned_by`)
  SELECT `emp_id`, `id`, 'official', 'migration' FROM `resources` WHERE `emp_id` IS NOT NULL;

-- Departments become teams (P-04 / P-17); every resource is a member of its department team.
INSERT IGNORE INTO `teams` (`name`, `kind`)
  SELECT DISTINCT TRIM(`dept`), 'department' FROM `resources` WHERE `dept` IS NOT NULL AND TRIM(`dept`) <> '';
INSERT IGNORE INTO `teams` (`name`, `kind`)
  SELECT TRIM(jt.`name`), 'department' FROM `settings` s,
    JSON_TABLE(s.`value`, '$[*]' COLUMNS (`name` VARCHAR(64) PATH '$')) jt
  WHERE s.`key` = 'departments' AND jt.`name` IS NOT NULL AND TRIM(jt.`name`) <> '';
INSERT IGNORE INTO `team_members` (`team_id`, `resource_id`)
  SELECT t.`id`, r.`id` FROM `resources` r JOIN `teams` t ON t.`name` = TRIM(r.`dept`);

-- Studio time zone and historical-editing policy (B-27); proficiency levels (P-16). Existing values are kept.
INSERT IGNORE INTO `settings` (`key`, `value`, `updated_at`, `updated_by`) VALUES
  ('studioTimeZone', '"Asia/Kolkata"', CURRENT_TIMESTAMP(3), 'migration'),
  ('bookingHistoryPolicy', '{"lockPast":true}', CURRENT_TIMESTAMP(3), 'migration'),
  ('proficiencyLevels', '["Beginner","Intermediate","Advanced","Expert"]', CURRENT_TIMESTAMP(3), 'migration');

-- Counter for temporary employee IDs (TMP-000001 …). It only increases, so temporary IDs are never reused.
INSERT IGNORE INTO `meta` (`key`, `value`) VALUES ('temp_emp_seq', '0');
