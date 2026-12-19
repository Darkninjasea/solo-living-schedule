-- Rolls back migration 20261219080000_v2_collaboration (V2 collaboration). Take a backup first.
-- Private schedules and tasks become visible to the partner again; partner roles go back to the
-- plain permission list. Deploy the application version from before this phase with it.
--
--   mysql -u <user> -p <database> < database/rollback/20261219080000_v2_collaboration.sql

ALTER TABLE `audit_logs` DROP FOREIGN KEY `audit_logs_subject_user_id_fkey`;
DROP INDEX `audit_logs_subject_user_id_created_at_idx` ON `audit_logs`;
ALTER TABLE `audit_logs` DROP COLUMN `subject_user_id`;
ALTER TABLE `shared_workspaces` DROP COLUMN `partner_role_name`, DROP COLUMN `partner_role`;
DROP INDEX `tasks_user_id_visibility_idx` ON `tasks`;
DROP INDEX `schedules_user_id_visibility_idx` ON `schedules`;
ALTER TABLE `tasks` DROP COLUMN `visibility`;
ALTER TABLE `schedules` DROP COLUMN `visibility`;
DELETE FROM `_prisma_migrations` WHERE `migration_name` = '20261219080000_v2_collaboration';
