-- Rolls back migration 20261219140000_v2_core_life (V2 core life management). Take a backup
-- first. Repeating tasks stop repeating (each stays as a single task), change histories,
-- achievements and challenges are deleted, habit amounts and partial days are removed, and
-- notifications of the new kinds are deleted. Deploy the application version from before this
-- phase with it.
--
--   mysql -u <user> -p <database> < database/rollback/20261219140000_v2_core_life.sql

DELETE FROM `notifications` WHERE `type` IN ('HABIT_REMINDER', 'MEAL_REMINDER', 'INVITATION', 'SCHEDULE_CONFLICT', 'ACHIEVEMENT', 'CHALLENGE_UPDATE');
ALTER TABLE `notifications` MODIFY `type` ENUM('EVENT_REMINDER', 'ROUTINE_REMINDER', 'TASK_REMINDER', 'TASK_OVERDUE', 'BUDGET_ALERT', 'BILL_REMINDER', 'BILL_OVERDUE', 'SAVINGS_MILESTONE', 'INVENTORY_ALERT', 'CHORE_REMINDER', 'SLEEP_REMINDER', 'HEALTH_REMINDER', 'AUTOMATION', 'SCHEDULE_CHANGE', 'TASK_UPDATE', 'NOTE_POSTED', 'MESSAGE_RECEIVED', 'DEADLINE_SOON') NOT NULL;
DROP TABLE `challenge_checkins`;
DROP TABLE `challenge_participants`;
DROP TABLE `challenges`;
DROP TABLE `achievements`;
DELETE FROM `habit_checkins` WHERE `status` = 'PARTIAL';
ALTER TABLE `habit_checkins` DROP COLUMN `amount`, MODIFY `status` ENUM('DONE', 'REST') NOT NULL;
ALTER TABLE `habits` DROP COLUMN `reminder_time`, DROP COLUMN `daily_target`, DROP COLUMN `unit`;
ALTER TABLE `chore_completions` DROP FOREIGN KEY `chore_completions_completed_by_id_fkey`;
DROP INDEX `chore_completions_completed_by_id_idx` ON `chore_completions`;
ALTER TABLE `chore_completions` DROP COLUMN `completed_by_id`;
ALTER TABLE `chores` DROP COLUMN `assignment`;
DROP TABLE `record_history`;
DROP INDEX `tasks_spawned_from_id_idx` ON `tasks`;
DROP INDEX `tasks_series_id_idx` ON `tasks`;
ALTER TABLE `tasks`
    DROP COLUMN `spawned_from_id`, DROP COLUMN `series_index`, DROP COLUMN `series_id`,
    DROP COLUMN `recurrence_anchor`, DROP COLUMN `recurrence_count`, DROP COLUMN `recurrence_until`,
    DROP COLUMN `recurrence_weekdays`, DROP COLUMN `recurrence_interval`, DROP COLUMN `recurrence_frequency`;
DELETE FROM `_prisma_migrations` WHERE `migration_name` = '20261219140000_v2_core_life';
