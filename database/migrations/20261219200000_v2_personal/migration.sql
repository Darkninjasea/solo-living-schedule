-- SOLO LIVING SCHEDULE V2, phase 4: personal management. Private and shared transactions,
-- expenses two partners split (with settling up), shared meals that each person logs to their
-- own nutrition record, hand corrections of logged food, and the wellness module (exercise,
-- daily check-ins with an optional encrypted journal, weekly goals).
-- Rollback: database/rollback/20261219200000_v2_personal.sql.

-- AlterTable: each transaction says who may see it. PRIVATE stays the owner's; SHARED is shown
-- to a partner allowed to manage finances. A transaction can be someone's share of a shared
-- expense, added to their own books.
ALTER TABLE `transactions`
    ADD COLUMN `visibility` ENUM('PRIVATE', 'SHARED') NOT NULL DEFAULT 'PRIVATE',
    ADD COLUMN `shared_expense_id` CHAR(36) NULL;
CREATE INDEX `transactions_shared_expense_id_idx` ON `transactions`(`shared_expense_id`);
CREATE INDEX `transactions_user_id_visibility_occurred_on_idx` ON `transactions`(`user_id`, `visibility`, `occurred_on`);

-- A partner who could already manage the owner's finances keeps seeing what was there.
UPDATE `transactions` t
    JOIN `shared_workspaces` w ON w.`owner_id` = t.`user_id`
    JOIN `role_permissions` p ON p.`workspace_id` = w.`id` AND p.`role` = 'PARTNER'
        AND p.`permission` = 'finance.manage' AND p.`allowed` = 1
SET t.`visibility` = 'SHARED';

-- New partner permissions are on by default, except for the Viewer role, which changes nothing.
INSERT IGNORE INTO `role_permissions` (`id`, `workspace_id`, `role`, `permission`, `allowed`, `updated_at`)
SELECT UUID(), w.`id`, 'PARTNER', k.`permission`, 0, CURRENT_TIMESTAMP(3)
FROM `shared_workspaces` w
    JOIN (SELECT 'expenses.share' AS `permission` UNION ALL SELECT 'challenges.join') k
WHERE w.`partner_role` = 'VIEWER';

-- CreateTable: an expense two partners share. `owner_id` and `partner_id` are the two people
-- (the workspace owner and the partner at the time); the shares always add up to the amount.
CREATE TABLE `shared_expenses` (
    `id` CHAR(36) NOT NULL,
    `owner_id` CHAR(36) NOT NULL,
    `partner_id` CHAR(36) NOT NULL,
    `paid_by_id` CHAR(36) NOT NULL,
    `created_by_id` CHAR(36) NULL,
    `occurred_on` DATE NOT NULL,
    `description` VARCHAR(120) NOT NULL,
    `category` VARCHAR(32) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `split` ENUM('EQUAL', 'PERCENT', 'EXACT', 'PAYER_ONLY', 'OTHER_ONLY') NOT NULL DEFAULT 'EQUAL',
    `payer_percent` TINYINT UNSIGNED NULL,
    `owner_share` DECIMAL(15, 2) NOT NULL,
    `partner_share` DECIMAL(15, 2) NOT NULL,
    `notes` VARCHAR(300) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `shared_expenses_owner_id_partner_id_occurred_on_idx`(`owner_id`, `partner_id`, `occurred_on`),
    INDEX `shared_expenses_partner_id_idx`(`partner_id`),
    INDEX `shared_expenses_paid_by_id_idx`(`paid_by_id`),
    INDEX `shared_expenses_created_by_id_idx`(`created_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `shared_expenses` ADD CONSTRAINT `shared_expenses_owner_id_fkey` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `shared_expenses` ADD CONSTRAINT `shared_expenses_partner_id_fkey` FOREIGN KEY (`partner_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `shared_expenses` ADD CONSTRAINT `shared_expenses_paid_by_id_fkey` FOREIGN KEY (`paid_by_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `shared_expenses` ADD CONSTRAINT `shared_expenses_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `transactions` ADD CONSTRAINT `transactions_shared_expense_id_fkey` FOREIGN KEY (`shared_expense_id`) REFERENCES `shared_expenses`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable: one partner paying the other back.
CREATE TABLE `expense_settlements` (
    `id` CHAR(36) NOT NULL,
    `owner_id` CHAR(36) NOT NULL,
    `partner_id` CHAR(36) NOT NULL,
    `from_id` CHAR(36) NOT NULL,
    `to_id` CHAR(36) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `occurred_on` DATE NOT NULL,
    `note` VARCHAR(200) NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `expense_settlements_owner_id_partner_id_occurred_on_idx`(`owner_id`, `partner_id`, `occurred_on`),
    INDEX `expense_settlements_partner_id_idx`(`partner_id`),
    INDEX `expense_settlements_from_id_idx`(`from_id`),
    INDEX `expense_settlements_to_id_idx`(`to_id`),
    INDEX `expense_settlements_created_by_id_idx`(`created_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `expense_settlements` ADD CONSTRAINT `expense_settlements_owner_id_fkey` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `expense_settlements` ADD CONSTRAINT `expense_settlements_partner_id_fkey` FOREIGN KEY (`partner_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `expense_settlements` ADD CONSTRAINT `expense_settlements_from_id_fkey` FOREIGN KEY (`from_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `expense_settlements` ADD CONSTRAINT `expense_settlements_to_id_fkey` FOREIGN KEY (`to_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `expense_settlements` ADD CONSTRAINT `expense_settlements_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable: who a planned meal is for, and each eater's own confirmation (logged to their own
-- nutrition record, against their own targets).
ALTER TABLE `meal_plans` ADD COLUMN `for_whom` ENUM('OWNER', 'PARTNER', 'BOTH') NOT NULL DEFAULT 'OWNER';
CREATE TABLE `meal_portions` (
    `meal_plan_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `servings` DECIMAL(10, 3) NOT NULL,
    `food_log_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `meal_portions_user_id_idx`(`user_id`),
    PRIMARY KEY (`meal_plan_id`, `user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `meal_portions` ADD CONSTRAINT `meal_portions_meal_plan_id_fkey` FOREIGN KEY (`meal_plan_id`) REFERENCES `meal_plans`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `meal_portions` ADD CONSTRAINT `meal_portions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
INSERT INTO `meal_portions` (`meal_plan_id`, `user_id`, `servings`, `food_log_id`, `created_at`)
SELECT `id`, `user_id`, `servings`, `food_log_id`, `updated_at` FROM `meal_plans` WHERE `status` = 'EATEN';

-- AlterTable: logged food corrected by hand.
ALTER TABLE `food_logs` ADD COLUMN `corrected_at` DATETIME(3) NULL;

-- CreateTable: wellness.
CREATE TABLE `exercise_logs` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `activity` VARCHAR(20) NOT NULL,
    `name` VARCHAR(80) NULL,
    `minutes` SMALLINT UNSIGNED NOT NULL,
    `intensity` ENUM('LIGHT', 'MODERATE', 'VIGOROUS') NOT NULL DEFAULT 'MODERATE',
    `notes` VARCHAR(300) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `exercise_logs_user_id_date_idx`(`user_id`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `exercise_logs` ADD CONSTRAINT `exercise_logs_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE `wellness_checkins` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `mood` TINYINT UNSIGNED NOT NULL,
    `energy` TINYINT UNSIGNED NOT NULL,
    `stress` TINYINT UNSIGNED NOT NULL,
    `journal_sealed` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `wellness_checkins_user_id_date_key`(`user_id`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `wellness_checkins` ADD CONSTRAINT `wellness_checkins_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE `wellness_goals` (
    `user_id` CHAR(36) NOT NULL,
    `active_minutes_week` SMALLINT UNSIGNED NOT NULL DEFAULT 150,
    `active_days_week` TINYINT UNSIGNED NULL,
    `checkin_reminder` CHAR(5) NULL,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `wellness_goals` ADD CONSTRAINT `wellness_goals_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable: new notification kinds.
ALTER TABLE `notifications` MODIFY `type` ENUM('EVENT_REMINDER', 'ROUTINE_REMINDER', 'TASK_REMINDER', 'TASK_OVERDUE', 'BUDGET_ALERT', 'BILL_REMINDER', 'BILL_OVERDUE', 'SAVINGS_MILESTONE', 'INVENTORY_ALERT', 'CHORE_REMINDER', 'SLEEP_REMINDER', 'HEALTH_REMINDER', 'AUTOMATION', 'SCHEDULE_CHANGE', 'TASK_UPDATE', 'NOTE_POSTED', 'MESSAGE_RECEIVED', 'DEADLINE_SOON', 'HABIT_REMINDER', 'MEAL_REMINDER', 'INVITATION', 'SCHEDULE_CONFLICT', 'ACHIEVEMENT', 'CHALLENGE_UPDATE', 'WELLNESS_REMINDER', 'SHARED_EXPENSE') NOT NULL;
