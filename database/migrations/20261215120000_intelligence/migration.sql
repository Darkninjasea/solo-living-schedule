-- Phase 6: automation engine, weekly reports, assistant conversations, food-photo estimates.

-- AlterTable
ALTER TABLE `notifications` MODIFY `type` ENUM('EVENT_REMINDER', 'ROUTINE_REMINDER', 'TASK_REMINDER', 'TASK_OVERDUE', 'BUDGET_ALERT', 'BILL_REMINDER', 'BILL_OVERDUE', 'SAVINGS_MILESTONE', 'INVENTORY_ALERT', 'CHORE_REMINDER', 'SLEEP_REMINDER', 'HEALTH_REMINDER', 'AUTOMATION') NOT NULL;

-- AlterTable
ALTER TABLE `user_settings`
    ADD COLUMN `ai_enabled` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `ai_decided_at` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `automation_rules` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `kind` VARCHAR(40) NOT NULL,
    `enabled` BOOLEAN NOT NULL,
    `time` CHAR(5) NULL,
    `weekdays` JSON NULL,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `automation_rules_user_id_kind_key`(`user_id`, `kind`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `automation_logs` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `kind` VARCHAR(40) NOT NULL,
    `run_key` VARCHAR(96) NOT NULL,
    `status` ENUM('SUCCEEDED', 'SKIPPED', 'FAILED') NOT NULL,
    `attempts` TINYINT UNSIGNED NOT NULL DEFAULT 1,
    `manual` BOOLEAN NOT NULL DEFAULT false,
    `late` BOOLEAN NOT NULL DEFAULT false,
    `scheduled_for` DATETIME(3) NULL,
    `started_at` DATETIME(3) NOT NULL,
    `finished_at` DATETIME(3) NOT NULL,
    `message` VARCHAR(1000) NULL,
    `error` VARCHAR(1000) NULL,

    UNIQUE INDEX `automation_logs_user_id_run_key_key`(`user_id`, `run_key`),
    INDEX `automation_logs_user_id_finished_at_idx`(`user_id`, `finished_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `weekly_reports` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `week_start` DATE NOT NULL,
    `data_sealed` MEDIUMTEXT NOT NULL,
    `ai_sealed` TEXT NULL,
    `ai_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `weekly_reports_user_id_week_start_key`(`user_id`, `week_start`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ai_conversations` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `title_sealed` TEXT NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `ai_conversations_user_id_updated_at_idx`(`user_id`, `updated_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ai_messages` (
    `id` CHAR(36) NOT NULL,
    `conversation_id` CHAR(36) NOT NULL,
    `role` ENUM('USER', 'ASSISTANT') NOT NULL,
    `content_sealed` MEDIUMTEXT NOT NULL,
    `looked_at` JSON NOT NULL,
    `actions_sealed` MEDIUMTEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ai_messages_conversation_id_created_at_idx`(`conversation_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `food_photo_analyses` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `meal` ENUM('BREAKFAST', 'LUNCH', 'DINNER', 'SNACK') NOT NULL,
    `status` ENUM('PENDING', 'CONFIRMED', 'DISCARDED') NOT NULL DEFAULT 'PENDING',
    `result_sealed` TEXT NOT NULL,
    `provider` VARCHAR(40) NOT NULL,
    `food_log_ids` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `decided_at` DATETIME(3) NULL,

    INDEX `food_photo_analyses_user_id_created_at_idx`(`user_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `automation_rules` ADD CONSTRAINT `automation_rules_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `automation_logs` ADD CONSTRAINT `automation_logs_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `weekly_reports` ADD CONSTRAINT `weekly_reports_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ai_conversations` ADD CONSTRAINT `ai_conversations_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ai_messages` ADD CONSTRAINT `ai_messages_conversation_id_fkey` FOREIGN KEY (`conversation_id`) REFERENCES `ai_conversations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `food_photo_analyses` ADD CONSTRAINT `food_photo_analyses_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
