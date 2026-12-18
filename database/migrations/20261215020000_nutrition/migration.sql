-- CreateTable
CREATE TABLE `foods` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `brand` VARCHAR(80) NULL,
    `state` ENUM('RAW', 'COOKED', 'PACKAGED') NOT NULL,
    `serving_label` VARCHAR(80) NOT NULL,
    `kcal` INTEGER UNSIGNED NOT NULL,
    `protein_tenths` INTEGER UNSIGNED NOT NULL,
    `carbs_tenths` INTEGER UNSIGNED NOT NULL,
    `fat_tenths` INTEGER UNSIGNED NOT NULL,
    `fiber_tenths` INTEGER UNSIGNED NOT NULL,
    `source` ENUM('LABEL', 'ESTIMATE') NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `foods_user_id_name_idx`(`user_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `nutrition_targets` (
    `user_id` CHAR(36) NOT NULL,
    `kcal` INTEGER UNSIGNED NULL,
    `protein_tenths` INTEGER UNSIGNED NULL,
    `carbs_tenths` INTEGER UNSIGNED NULL,
    `fat_tenths` INTEGER UNSIGNED NULL,
    `fiber_tenths` INTEGER UNSIGNED NULL,
    `water_ml` INTEGER UNSIGNED NULL,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `food_logs` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `meal` ENUM('BREAKFAST', 'LUNCH', 'DINNER', 'SNACK') NOT NULL,
    `kind` ENUM('FOOD', 'RECIPE', 'MANUAL', 'MEAL_PLAN') NOT NULL,
    `source_id` CHAR(36) NULL,
    `name` VARCHAR(100) NOT NULL,
    `state` ENUM('RAW', 'COOKED', 'PACKAGED') NULL,
    `servings` DECIMAL(10, 3) NOT NULL,
    `serving_label` VARCHAR(80) NULL,
    `kcal` INTEGER UNSIGNED NOT NULL,
    `protein_tenths` INTEGER UNSIGNED NOT NULL,
    `carbs_tenths` INTEGER UNSIGNED NOT NULL,
    `fat_tenths` INTEGER UNSIGNED NOT NULL,
    `fiber_tenths` INTEGER UNSIGNED NOT NULL,
    `nutrition_source` ENUM('LABEL', 'ESTIMATE') NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `food_logs_user_id_date_idx`(`user_id`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `water_logs` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `ml` SMALLINT UNSIGNED NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `water_logs_user_id_date_idx`(`user_id`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `foods` ADD CONSTRAINT `foods_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `nutrition_targets` ADD CONSTRAINT `nutrition_targets_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `food_logs` ADD CONSTRAINT `food_logs_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `water_logs` ADD CONSTRAINT `water_logs_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
