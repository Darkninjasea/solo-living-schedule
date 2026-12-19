-- Rolls back migration 20261219200000_v2_personal (V2 personal management). Take a backup
-- first. Shared expenses, settlements, exercise logs, wellness check-ins (journals included) and
-- wellness goals are deleted; the partner's own entries for shared meals stay in their nutrition
-- record but are no longer linked to the meal; every transaction becomes visible to a partner
-- allowed to manage finances again, as before this phase. Deploy the application version from
-- before this phase with it.
--
--   mysql -u <user> -p <database> < database/rollback/20261219200000_v2_personal.sql

DELETE FROM `notifications` WHERE `type` IN ('WELLNESS_REMINDER', 'SHARED_EXPENSE');
ALTER TABLE `notifications` MODIFY `type` ENUM('EVENT_REMINDER', 'ROUTINE_REMINDER', 'TASK_REMINDER', 'TASK_OVERDUE', 'BUDGET_ALERT', 'BILL_REMINDER', 'BILL_OVERDUE', 'SAVINGS_MILESTONE', 'INVENTORY_ALERT', 'CHORE_REMINDER', 'SLEEP_REMINDER', 'HEALTH_REMINDER', 'AUTOMATION', 'SCHEDULE_CHANGE', 'TASK_UPDATE', 'NOTE_POSTED', 'MESSAGE_RECEIVED', 'DEADLINE_SOON', 'HABIT_REMINDER', 'MEAL_REMINDER', 'INVITATION', 'SCHEDULE_CONFLICT', 'ACHIEVEMENT', 'CHALLENGE_UPDATE') NOT NULL;
DROP TABLE `wellness_goals`;
DROP TABLE `wellness_checkins`;
DROP TABLE `exercise_logs`;
ALTER TABLE `food_logs` DROP COLUMN `corrected_at`;
DROP TABLE `meal_portions`;
ALTER TABLE `meal_plans` DROP COLUMN `for_whom`;
DROP TABLE `expense_settlements`;
ALTER TABLE `transactions` DROP FOREIGN KEY `transactions_shared_expense_id_fkey`;
DROP TABLE `shared_expenses`;
DROP INDEX `transactions_user_id_visibility_occurred_on_idx` ON `transactions`;
DROP INDEX `transactions_shared_expense_id_idx` ON `transactions`;
ALTER TABLE `transactions` DROP COLUMN `shared_expense_id`, DROP COLUMN `visibility`;
DELETE FROM `role_permissions` WHERE `permission` = 'expenses.share';
DELETE FROM `_prisma_migrations` WHERE `migration_name` = '20261219200000_v2_personal';
