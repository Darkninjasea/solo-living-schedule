-- AlterTable
ALTER TABLE `user_settings` ADD COLUMN `week_starts_on` TINYINT UNSIGNED NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE `task_categories` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `slug` VARCHAR(32) NOT NULL,
    `name` VARCHAR(40) NOT NULL,
    `color` CHAR(7) NOT NULL,
    `sort_order` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    `is_system` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `task_categories_user_id_sort_order_idx`(`user_id`, `sort_order`),
    UNIQUE INDEX `task_categories_user_id_slug_key`(`user_id`, `slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `schedules` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `kind` ENUM('EVENT', 'ROUTINE') NOT NULL DEFAULT 'EVENT',
    `routine_period` ENUM('MORNING', 'EVENING') NULL,
    `title` VARCHAR(120) NOT NULL,
    `description` TEXT NULL,
    `location` VARCHAR(160) NULL,
    `category_id` CHAR(36) NULL,
    `all_day` BOOLEAN NOT NULL DEFAULT false,
    `start_at` DATETIME(3) NOT NULL,
    `end_at` DATETIME(3) NOT NULL,
    `timezone` VARCHAR(64) NOT NULL DEFAULT 'Asia/Manila',
    `recurrence_frequency` ENUM('DAILY', 'WEEKLY', 'MONTHLY') NULL,
    `recurrence_interval` SMALLINT UNSIGNED NOT NULL DEFAULT 1,
    `recurrence_weekdays` TINYINT UNSIGNED NULL,
    `recurrence_until` DATE NULL,
    `recurrence_count` SMALLINT UNSIGNED NULL,
    `recurrence_signature` CHAR(64) NULL,
    `reminder_minutes` SMALLINT UNSIGNED NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `schedules_user_id_start_at_idx`(`user_id`, `start_at`),
    INDEX `schedules_user_id_kind_idx`(`user_id`, `kind`),
    INDEX `schedules_category_id_idx`(`category_id`),
    UNIQUE INDEX `schedules_user_id_recurrence_signature_start_at_key`(`user_id`, `recurrence_signature`, `start_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `schedule_exceptions` (
    `id` CHAR(36) NOT NULL,
    `schedule_id` CHAR(36) NOT NULL,
    `original_start` DATETIME(3) NOT NULL,
    `status` ENUM('MOVED', 'CANCELLED') NOT NULL,
    `start_at` DATETIME(3) NULL,
    `end_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `schedule_exceptions_schedule_id_original_start_key`(`schedule_id`, `original_start`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `routine_steps` (
    `id` CHAR(36) NOT NULL,
    `schedule_id` CHAR(36) NOT NULL,
    `title` VARCHAR(120) NOT NULL,
    `position` SMALLINT UNSIGNED NOT NULL,
    `duration_minutes` SMALLINT UNSIGNED NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `routine_steps_schedule_id_position_idx`(`schedule_id`, `position`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `routine_step_logs` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `step_id` CHAR(36) NOT NULL,
    `occurrence_date` DATE NOT NULL,
    `completed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `routine_step_logs_user_id_occurrence_date_idx`(`user_id`, `occurrence_date`),
    UNIQUE INDEX `routine_step_logs_step_id_occurrence_date_key`(`step_id`, `occurrence_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tasks` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `notes` TEXT NULL,
    `category_id` CHAR(36) NULL,
    `priority` ENUM('LOW', 'MEDIUM', 'HIGH', 'URGENT') NOT NULL DEFAULT 'MEDIUM',
    `due_at` DATETIME(3) NULL,
    `due_has_time` BOOLEAN NOT NULL DEFAULT false,
    `remind_at` DATETIME(3) NULL,
    `completed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `tasks_user_id_completed_at_due_at_idx`(`user_id`, `completed_at`, `due_at`),
    INDEX `tasks_user_id_remind_at_idx`(`user_id`, `remind_at`),
    INDEX `tasks_category_id_idx`(`category_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notifications` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `type` ENUM('EVENT_REMINDER', 'ROUTINE_REMINDER', 'TASK_REMINDER', 'TASK_OVERDUE') NOT NULL,
    `title` VARCHAR(160) NOT NULL,
    `body` VARCHAR(500) NULL,
    `link` VARCHAR(255) NULL,
    `source_type` VARCHAR(32) NULL,
    `source_id` VARCHAR(64) NULL,
    `dedupe_key` VARCHAR(191) NOT NULL,
    `scheduled_for` DATETIME(3) NULL,
    `read_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `notifications_user_id_read_at_idx`(`user_id`, `read_at`),
    INDEX `notifications_user_id_created_at_idx`(`user_id`, `created_at`),
    UNIQUE INDEX `notifications_user_id_dedupe_key_key`(`user_id`, `dedupe_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `scheduled_jobs` (
    `name` VARCHAR(64) NOT NULL,
    `cursor` DATETIME(3) NULL,
    `locked_until` DATETIME(3) NULL,
    `locked_by` VARCHAR(64) NULL,
    `last_started_at` DATETIME(3) NULL,
    `last_succeeded_at` DATETIME(3) NULL,
    `last_failed_at` DATETIME(3) NULL,
    `last_error` VARCHAR(1000) NULL,
    `consecutive_failures` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`name`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `task_categories` ADD CONSTRAINT `task_categories_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `schedules` ADD CONSTRAINT `schedules_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `schedules` ADD CONSTRAINT `schedules_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `task_categories`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `schedule_exceptions` ADD CONSTRAINT `schedule_exceptions_schedule_id_fkey` FOREIGN KEY (`schedule_id`) REFERENCES `schedules`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `routine_steps` ADD CONSTRAINT `routine_steps_schedule_id_fkey` FOREIGN KEY (`schedule_id`) REFERENCES `schedules`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `routine_step_logs` ADD CONSTRAINT `routine_step_logs_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `routine_step_logs` ADD CONSTRAINT `routine_step_logs_step_id_fkey` FOREIGN KEY (`step_id`) REFERENCES `routine_steps`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `task_categories`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
