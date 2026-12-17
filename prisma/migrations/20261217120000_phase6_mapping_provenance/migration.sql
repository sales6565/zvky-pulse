-- Phase 6: project-mapping provenance on bookings (DECISIONS P-45). Forward-only.
-- Backfill without guessing:
--   bookings made in Pulse with a project: a person chose the project (B-01) -> manual;
--   MIS bookings with a project: the project was either inferred by the import (single open project) or assigned
--   later; the source cannot be established from the stored data -> review (flagged, never treated as confirmed).

-- AlterTable
ALTER TABLE `allocations` ADD COLUMN `mapping_source` ENUM('manual', 'carried', 'review') NULL;

-- Backfill
UPDATE `allocations` SET `mapping_source` = 'manual' WHERE `project_id` IS NOT NULL AND `src` = 'manual';
UPDATE `allocations` SET `mapping_source` = 'review' WHERE `project_id` IS NOT NULL AND `src` = 'mis';
