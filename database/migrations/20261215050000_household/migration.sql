-- CreateTable
CREATE TABLE `chores` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `title` VARCHAR(100) NOT NULL,
    `category` VARCHAR(32) NOT NULL,
    `frequency` ENUM('ONCE', 'DAILY', 'WEEKLY', 'MONTHLY') NOT NULL,
    `every` TINYINT UNSIGNED NOT NULL DEFAULT 1,
    `weekdays_mask` TINYINT UNSIGNED NOT NULL DEFAULT 0,
    `day_of_month` TINYINT UNSIGNED NULL,
    `start_date` DATE NOT NULL,
    `reminder_time` CHAR(5) NULL,
    `notes` VARCHAR(300) NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `chores_user_id_active_idx`(`user_id`, `active`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `chore_completions` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `chore_id` CHAR(36) NOT NULL,
    `due_date` DATE NOT NULL,
    `completed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `note` VARCHAR(200) NULL,

    UNIQUE INDEX `chore_completions_chore_id_due_date_key`(`chore_id`, `due_date`),
    INDEX `chore_completions_user_id_due_date_idx`(`user_id`, `due_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `chores` ADD CONSTRAINT `chores_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `chore_completions` ADD CONSTRAINT `chore_completions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `chore_completions` ADD CONSTRAINT `chore_completions_chore_id_fkey` FOREIGN KEY (`chore_id`) REFERENCES `chores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
