-- Phase 7: database-level integrity checks (forward-only). The application already validates these; the
-- constraints make the database refuse an impossible row even if a future bug or a manual SQL session tries.
-- Only rules that every valid row has always satisfied are added (verified on the synthetic seed, the MIS
-- round-trip data and the private reference import). Prisma does not model CHECK constraints; they are
-- documented in DATABASE.md.

ALTER TABLE `allocations`
  ADD CONSTRAINT `chk_allocations_dates` CHECK (`e` >= `s`),
  ADD CONSTRAINT `chk_allocations_pct` CHECK (`pct` BETWEEN 1 AND 100);

ALTER TABLE `resources`
  ADD CONSTRAINT `chk_resources_versions` CHECK (`version` >= 0 AND `alloc_version` >= 0);
ALTER TABLE `projects` ADD CONSTRAINT `chk_projects_version` CHECK (`version` >= 0);
ALTER TABLE `clients` ADD CONSTRAINT `chk_clients_version` CHECK (`version` >= 0);
ALTER TABLE `holidays` ADD CONSTRAINT `chk_holidays_version` CHECK (`version` >= 0);
ALTER TABLE `settings` ADD CONSTRAINT `chk_settings_version` CHECK (`version` >= 0);
ALTER TABLE `users` ADD CONSTRAINT `chk_users_version` CHECK (`version` >= 0);
