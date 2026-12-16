/*
  Phase 2: authentication, sessions and permissions.
  The sessions table has never held data in any environment (sessions arrive in this phase), so the
  primary-key change below loses nothing.

  Warnings (generated):

  - The primary key for the `sessions` table will be changed. If it partially fails, the table could be left without primary key constraint.
  - You are about to drop the column `data` on the `sessions` table. All the data in the column will be lost.
  - You are about to alter the column `sid` on the `sessions` table. The data in that column could be lost. The data in that column will be cast from `VarChar(128)` to `Char(64)`.
  - Added the required column `csrf_token` to the `sessions` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE `activity_log` ADD COLUMN `outcome` ENUM('success', 'failure', 'denied') NOT NULL DEFAULT 'success';

-- AlterTable
ALTER TABLE `sessions` DROP PRIMARY KEY,
    DROP COLUMN `data`,
    ADD COLUMN `csrf_token` VARCHAR(64) NOT NULL,
    MODIFY `sid` CHAR(64) NOT NULL,
    ADD PRIMARY KEY (`sid`);

-- AlterTable
ALTER TABLE `users` ADD COLUMN `deactivated_at` DATETIME(3) NULL,
    ADD COLUMN `deactivated_by` INTEGER NULL,
    ADD COLUMN `resource_scope` ENUM('all', 'teams') NULL;

-- CreateTable
CREATE TABLE `auth_flows` (
    `state_hash` CHAR(64) NOT NULL,
    `nonce` VARCHAR(128) NOT NULL,
    `code_verifier` VARCHAR(128) NOT NULL,
    `return_to` VARCHAR(512) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expires_at` DATETIME(3) NOT NULL,

    INDEX `auth_flows_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`state_hash`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_permissions` (
    `user_id` INTEGER NOT NULL,
    `permission` VARCHAR(64) NOT NULL,
    `effect` ENUM('grant', 'deny') NOT NULL,
    `granted_by` INTEGER NULL,
    `granted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`user_id`, `permission`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_project_scopes` (
    `user_id` INTEGER NOT NULL,
    `project_id` VARCHAR(96) NOT NULL,
    `granted_by` INTEGER NULL,
    `granted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `user_project_scopes_project_id_idx`(`project_id`),
    PRIMARY KEY (`user_id`, `project_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_team_scopes` (
    `user_id` INTEGER NOT NULL,
    `team` VARCHAR(64) NOT NULL,
    `granted_by` INTEGER NULL,
    `granted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`user_id`, `team`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `activity_log_action_idx` ON `activity_log`(`action`);

-- CreateIndex
CREATE INDEX `sessions_last_seen_at_idx` ON `sessions`(`last_seen_at`);

-- AddForeignKey
ALTER TABLE `user_permissions` ADD CONSTRAINT `user_permissions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_project_scopes` ADD CONSTRAINT `user_project_scopes_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_project_scopes` ADD CONSTRAINT `user_project_scopes_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `user_team_scopes` ADD CONSTRAINT `user_team_scopes_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------------------
-- Hand-written section (not modelled by Prisma)
-- First-administrator bootstrap state (B-22): 'pending' until the first administrator is provisioned, then
-- 'done' for ever. The bootstrap transaction locks this row (SELECT ... FOR UPDATE), so concurrent sign-ins
-- cannot create two first administrators. Deactivating or removing administrators never resets it.
INSERT INTO `meta` (`key`, `value`) VALUES ('admin_bootstrap', 'pending');
ALTER TABLE `user_permissions` ADD CONSTRAINT `user_permissions_name_chk` CHECK (`permission` REGEXP '^[a-z_]+\\.[a-z_]+$');
