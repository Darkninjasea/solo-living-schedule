-- Rolls back the Shared Partner Assistant System: migrations
-- 20261216090000_partner_collaboration and 20261215130000_partner_accounts, newest first.
--
-- Take a backup first. This removes the partner's account (and her sessions, settings and
-- notifications), every invitation, permission, assistant note, message and reaction, the
-- "who added / edited / completed" columns, activity statuses, priorities and per-occurrence
-- statuses of schedules, notification actors and notification preferences. The owner's schedules,
-- tasks and every other record stay. Deploy the application version from before the partner
-- system together with this rollback.
--
--   mysql -u <user> -p <database> < database/rollback/partner_system.sql

-- 1. The partner's account, and notifications of the collaboration kinds.
DELETE `u` FROM `users` AS `u`
    JOIN `workspace_members` AS `m` ON `m`.`user_id` = `u`.`id`
    WHERE `m`.`role` = 'PARTNER';
DELETE FROM `notifications`
    WHERE `type` IN ('SCHEDULE_CHANGE', 'TASK_UPDATE', 'NOTE_POSTED', 'MESSAGE_RECEIVED', 'DEADLINE_SOON');

-- 2. Undo 20261216090000_partner_collaboration.
DROP TABLE `message_reactions`;
DROP TABLE `shared_messages`;
DROP TABLE `assistant_notes`;
DROP TABLE `schedule_occurrence_states`;

ALTER TABLE `schedules`
    DROP FOREIGN KEY `schedules_created_by_id_fkey`,
    DROP FOREIGN KEY `schedules_updated_by_id_fkey`,
    DROP FOREIGN KEY `schedules_assignee_id_fkey`;
ALTER TABLE `schedules`
    DROP INDEX `schedules_created_by_id_idx`,
    DROP INDEX `schedules_updated_by_id_idx`,
    DROP INDEX `schedules_assignee_id_idx`,
    DROP COLUMN `status`,
    DROP COLUMN `priority`,
    DROP COLUMN `created_by_id`,
    DROP COLUMN `updated_by_id`,
    DROP COLUMN `assignee_id`;

ALTER TABLE `tasks`
    DROP FOREIGN KEY `tasks_created_by_id_fkey`,
    DROP FOREIGN KEY `tasks_updated_by_id_fkey`,
    DROP FOREIGN KEY `tasks_assignee_id_fkey`,
    DROP FOREIGN KEY `tasks_completed_by_id_fkey`;
ALTER TABLE `tasks`
    DROP INDEX `tasks_created_by_id_idx`,
    DROP INDEX `tasks_updated_by_id_idx`,
    DROP INDEX `tasks_assignee_id_idx`,
    DROP INDEX `tasks_completed_by_id_idx`,
    DROP COLUMN `created_by_id`,
    DROP COLUMN `updated_by_id`,
    DROP COLUMN `assignee_id`,
    DROP COLUMN `completed_by_id`;

ALTER TABLE `notifications` DROP FOREIGN KEY `notifications_actor_id_fkey`;
ALTER TABLE `notifications`
    DROP INDEX `notifications_actor_id_idx`,
    DROP COLUMN `actor_id`,
    MODIFY `type` ENUM('EVENT_REMINDER', 'ROUTINE_REMINDER', 'TASK_REMINDER', 'TASK_OVERDUE', 'BUDGET_ALERT', 'BILL_REMINDER', 'BILL_OVERDUE', 'SAVINGS_MILESTONE', 'INVENTORY_ALERT', 'CHORE_REMINDER', 'SLEEP_REMINDER', 'HEALTH_REMINDER', 'AUTOMATION') NOT NULL;

ALTER TABLE `user_settings` DROP COLUMN `notification_preferences`;

-- 3. Undo 20261215130000_partner_accounts.
DROP TABLE `role_permissions`;
DROP TABLE `partner_invitations`;
DROP TABLE `workspace_members`;
DROP TABLE `shared_workspaces`;

-- 4. Tell Prisma the two migrations are no longer applied.
DELETE FROM `_prisma_migrations`
    WHERE `migration_name` IN ('20261216090000_partner_collaboration', '20261215130000_partner_accounts');
