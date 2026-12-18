-- AlterTable
ALTER TABLE `notifications` MODIFY `type` ENUM('EVENT_REMINDER', 'ROUTINE_REMINDER', 'TASK_REMINDER', 'TASK_OVERDUE', 'BUDGET_ALERT', 'BILL_REMINDER', 'BILL_OVERDUE', 'SAVINGS_MILESTONE', 'INVENTORY_ALERT', 'CHORE_REMINDER', 'SLEEP_REMINDER', 'HEALTH_REMINDER') NOT NULL;

-- CreateTable
CREATE TABLE `sleep_logs` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `bedtime` CHAR(5) NOT NULL,
    `asleep_time` CHAR(5) NULL,
    `wake_time` CHAR(5) NOT NULL,
    `bed_at` DATETIME(3) NOT NULL,
    `asleep_at` DATETIME(3) NULL,
    `wake_at` DATETIME(3) NOT NULL,
    `in_bed_minutes` SMALLINT UNSIGNED NOT NULL,
    `sleep_minutes` SMALLINT UNSIGNED NOT NULL,
    `awakenings` TINYINT UNSIGNED NULL,
    `awake_minutes` SMALLINT UNSIGNED NULL,
    `nap_minutes` SMALLINT UNSIGNED NULL,
    `quality` TINYINT UNSIGNED NULL,
    `energy` TINYINT UNSIGNED NULL,
    `notes_sealed` TEXT NULL,
    `source` ENUM('USER', 'IMPORT') NOT NULL DEFAULT 'USER',
    `import_id` CHAR(36) NULL,
    `rem_minutes` SMALLINT UNSIGNED NULL,
    `deep_minutes` SMALLINT UNSIGNED NULL,
    `light_minutes` SMALLINT UNSIGNED NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `sleep_logs_user_id_date_key`(`user_id`, `date`),
    INDEX `sleep_logs_import_id_idx`(`import_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sleep_factors` (
    `sleep_log_id` CHAR(36) NOT NULL,
    `caffeine_cups` TINYINT UNSIGNED NULL,
    `exercise_minutes` SMALLINT UNSIGNED NULL,
    `stress` TINYINT UNSIGNED NULL,
    `screen_minutes` SMALLINT UNSIGNED NULL,
    `late_meal` BOOLEAN NULL,
    `room` JSON NULL,
    `alcohol_drinks` TINYINT UNSIGNED NULL,

    PRIMARY KEY (`sleep_log_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sleep_goals` (
    `user_id` CHAR(36) NOT NULL,
    `bedtime` CHAR(5) NULL,
    `wake_time` CHAR(5) NULL,
    `duration_minutes` SMALLINT UNSIGNED NULL,
    `wind_down_routine_id` CHAR(36) NULL,
    `wake_routine_id` CHAR(36) NULL,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sleep_reminders` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `kind` ENUM('BEDTIME', 'WIND_DOWN', 'WAKE_UP') NOT NULL,
    `time` CHAR(5) NOT NULL,
    `weekdays_mask` TINYINT UNSIGNED NOT NULL DEFAULT 0,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `sleep_reminders_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sleep_import_logs` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `source_name` VARCHAR(60) NOT NULL,
    `file_name` VARCHAR(200) NOT NULL,
    `records` INTEGER UNSIGNED NOT NULL,
    `skipped` INTEGER UNSIGNED NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `sleep_import_logs_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sleep_device_connections` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `provider` VARCHAR(40) NOT NULL,
    `connected_at` DATETIME(3) NOT NULL,
    `disconnected_at` DATETIME(3) NULL,

    INDEX `sleep_device_connections_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `sleep_logs` ADD CONSTRAINT `sleep_logs_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sleep_logs` ADD CONSTRAINT `sleep_logs_import_id_fkey` FOREIGN KEY (`import_id`) REFERENCES `sleep_import_logs`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sleep_factors` ADD CONSTRAINT `sleep_factors_sleep_log_id_fkey` FOREIGN KEY (`sleep_log_id`) REFERENCES `sleep_logs`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sleep_goals` ADD CONSTRAINT `sleep_goals_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sleep_goals` ADD CONSTRAINT `sleep_goals_wind_down_routine_id_fkey` FOREIGN KEY (`wind_down_routine_id`) REFERENCES `schedules`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sleep_goals` ADD CONSTRAINT `sleep_goals_wake_routine_id_fkey` FOREIGN KEY (`wake_routine_id`) REFERENCES `schedules`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sleep_reminders` ADD CONSTRAINT `sleep_reminders_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sleep_import_logs` ADD CONSTRAINT `sleep_import_logs_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sleep_device_connections` ADD CONSTRAINT `sleep_device_connections_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
