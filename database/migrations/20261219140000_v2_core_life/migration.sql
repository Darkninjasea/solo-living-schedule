-- SOLO LIVING SCHEDULE V2, phase 3: core life management. Recurring tasks, a change history for
-- schedules and tasks, a shared household checklist (who does a chore, and who did it), habits
-- measured in amounts with reminders, achievements, shared challenges and new notifications.
-- Rollback: database/rollback/20261219140000_v2_core_life.sql.

-- AlterTable: a task can repeat. Completing one creates the next (series_id links them).
ALTER TABLE `tasks`
    ADD COLUMN `recurrence_frequency` ENUM('DAILY', 'WEEKLY', 'MONTHLY') NULL,
    ADD COLUMN `recurrence_interval` SMALLINT UNSIGNED NOT NULL DEFAULT 1,
    ADD COLUMN `recurrence_weekdays` TINYINT UNSIGNED NULL,
    ADD COLUMN `recurrence_until` DATE NULL,
    ADD COLUMN `recurrence_count` SMALLINT UNSIGNED NULL,
    ADD COLUMN `recurrence_anchor` DATE NULL,
    ADD COLUMN `series_id` CHAR(36) NULL,
    ADD COLUMN `series_index` SMALLINT UNSIGNED NOT NULL DEFAULT 1,
    ADD COLUMN `spawned_from_id` CHAR(36) NULL;
CREATE INDEX `tasks_series_id_idx` ON `tasks`(`series_id`);
CREATE INDEX `tasks_spawned_from_id_idx` ON `tasks`(`spawned_from_id`);

-- CreateTable: what changed on a schedule or task, by whom, with old and new values. Kept
-- after the record is deleted, so the history can say so.
CREATE TABLE `record_history` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `owner_id` CHAR(36) NOT NULL,
    `entity_type` ENUM('TASK', 'SCHEDULE') NOT NULL,
    `entity_id` CHAR(36) NOT NULL,
    `actor_id` CHAR(36) NULL,
    `action` VARCHAR(32) NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `changes` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `record_history_owner_id_entity_type_entity_id_id_idx`(`owner_id`, `entity_type`, `entity_id`, `id`),
    INDEX `record_history_actor_id_idx`(`actor_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `record_history` ADD CONSTRAINT `record_history_owner_id_fkey` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `record_history` ADD CONSTRAINT `record_history_actor_id_fkey` FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable: who does a chore (anyone, the owner, the partner, or taking turns), who did it.
ALTER TABLE `chores` ADD COLUMN `assignment` ENUM('ANYONE', 'OWNER', 'PARTNER', 'TAKE_TURNS') NOT NULL DEFAULT 'ANYONE';
ALTER TABLE `chore_completions` ADD COLUMN `completed_by_id` CHAR(36) NULL;
CREATE INDEX `chore_completions_completed_by_id_idx` ON `chore_completions`(`completed_by_id`);
ALTER TABLE `chore_completions` ADD CONSTRAINT `chore_completions_completed_by_id_fkey` FOREIGN KEY (`completed_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable: habits measured in an amount (minutes, pages…) with a daily target, a reminder
-- time, and a partial day (some, not enough) that neither counts nor breaks anything yet.
ALTER TABLE `habits`
    ADD COLUMN `unit` VARCHAR(16) NULL,
    ADD COLUMN `daily_target` DECIMAL(8, 2) NULL,
    ADD COLUMN `reminder_time` CHAR(5) NULL;
ALTER TABLE `habit_checkins`
    MODIFY `status` ENUM('DONE', 'REST', 'PARTIAL') NOT NULL,
    ADD COLUMN `amount` DECIMAL(8, 2) NULL;

-- CreateTable: achievements, earned once each.
CREATE TABLE `achievements` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `code` VARCHAR(80) NOT NULL,
    `detail` VARCHAR(120) NULL,
    `earned_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `achievements_user_id_code_key`(`user_id`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `achievements` ADD CONSTRAINT `achievements_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: shared challenges between two partners, in the workspace owner's records.
CREATE TABLE `challenges` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `title` VARCHAR(80) NOT NULL,
    `area` VARCHAR(32) NOT NULL,
    `unit` VARCHAR(16) NULL,
    `daily_target` DECIMAL(8, 2) NULL,
    `start_date` DATE NOT NULL,
    `days` SMALLINT UNSIGNED NOT NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `challenges_user_id_start_date_idx`(`user_id`, `start_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `challenge_participants` (
    `challenge_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `joined_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `challenge_participants_user_id_idx`(`user_id`),
    PRIMARY KEY (`challenge_id`, `user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `challenge_checkins` (
    `id` CHAR(36) NOT NULL,
    `challenge_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `amount` DECIMAL(8, 2) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `challenge_checkins_challenge_id_user_id_date_key`(`challenge_id`, `user_id`, `date`),
    INDEX `challenge_checkins_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `challenges` ADD CONSTRAINT `challenges_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `challenges` ADD CONSTRAINT `challenges_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `challenge_participants` ADD CONSTRAINT `challenge_participants_challenge_id_fkey` FOREIGN KEY (`challenge_id`) REFERENCES `challenges`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `challenge_participants` ADD CONSTRAINT `challenge_participants_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `challenge_checkins` ADD CONSTRAINT `challenge_checkins_challenge_id_fkey` FOREIGN KEY (`challenge_id`) REFERENCES `challenges`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `challenge_checkins` ADD CONSTRAINT `challenge_checkins_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable: new kinds of notification.
ALTER TABLE `notifications` MODIFY `type` ENUM('EVENT_REMINDER', 'ROUTINE_REMINDER', 'TASK_REMINDER', 'TASK_OVERDUE', 'BUDGET_ALERT', 'BILL_REMINDER', 'BILL_OVERDUE', 'SAVINGS_MILESTONE', 'INVENTORY_ALERT', 'CHORE_REMINDER', 'SLEEP_REMINDER', 'HEALTH_REMINDER', 'AUTOMATION', 'SCHEDULE_CHANGE', 'TASK_UPDATE', 'NOTE_POSTED', 'MESSAGE_RECEIVED', 'DEADLINE_SOON', 'HABIT_REMINDER', 'MEAL_REMINDER', 'INVITATION', 'SCHEDULE_CONFLICT', 'ACHIEVEMENT', 'CHALLENGE_UPDATE') NOT NULL;
