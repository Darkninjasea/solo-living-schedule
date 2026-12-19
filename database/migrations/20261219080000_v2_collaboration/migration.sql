-- SOLO LIVING SCHEDULE V2, phase 2: private or shared schedules and tasks, partner roles
-- (including a custom one), and whose records each history entry touched.
-- Rollback: database/rollback/20261219080000_v2_collaboration.sql.

-- AlterTable: everything that existed was visible to the partner, so it stays shared.
ALTER TABLE `schedules` ADD COLUMN `visibility` ENUM('PRIVATE', 'SHARED') NOT NULL DEFAULT 'SHARED';
ALTER TABLE `tasks` ADD COLUMN `visibility` ENUM('PRIVATE', 'SHARED') NOT NULL DEFAULT 'SHARED';
CREATE INDEX `schedules_user_id_visibility_idx` ON `schedules`(`user_id`, `visibility`);
CREATE INDEX `tasks_user_id_visibility_idx` ON `tasks`(`user_id`, `visibility`);

-- AlterTable: the partner's role (a preset, or Custom with its own name).
ALTER TABLE `shared_workspaces`
    ADD COLUMN `partner_role` ENUM('PARTNER', 'VIEWER', 'HOUSEHOLD', 'CUSTOM') NOT NULL DEFAULT 'PARTNER',
    ADD COLUMN `partner_role_name` VARCHAR(40) NULL;

-- AlterTable: user_id is who did it; subject_user_id is whose records it changed (they differ
-- when a partner works in the owner's workspace). Older entries leave it empty.
ALTER TABLE `audit_logs` ADD COLUMN `subject_user_id` CHAR(36) NULL;
CREATE INDEX `audit_logs_subject_user_id_created_at_idx` ON `audit_logs`(`subject_user_id`, `created_at`);
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_subject_user_id_fkey` FOREIGN KEY (`subject_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
