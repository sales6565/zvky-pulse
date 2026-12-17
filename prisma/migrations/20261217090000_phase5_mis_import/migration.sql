-- Phase 5: MIS import, leave-tracker import, preview/apply (DECISIONS P-34, P-38).
-- Original workbooks are never stored (B-09). `payload` holds only the sanitised parsed model between preview
-- and apply and is cleared afterwards. Forward-only.

-- AlterTable
ALTER TABLE `imports` ADD COLUMN `kind` ENUM('mis', 'leave') NOT NULL DEFAULT 'mis',
    ADD COLUMN `payload` JSON NULL,
    ADD COLUMN `fingerprint` CHAR(64) NULL,
    ADD COLUMN `expires_at` DATETIME(3) NULL,
    ADD COLUMN `reason` VARCHAR(500) NULL;

-- CreateIndex
CREATE INDEX `imports_status_expires_at_idx` ON `imports`(`status`, `expires_at`);
