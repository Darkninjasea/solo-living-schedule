-- CreateTable
CREATE TABLE `meal_plans` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `meal` ENUM('BREAKFAST', 'LUNCH', 'DINNER', 'SNACK') NOT NULL,
    `recipe_id` CHAR(36) NULL,
    `title` VARCHAR(100) NOT NULL,
    `servings` DECIMAL(10, 3) NOT NULL,
    `notes` VARCHAR(300) NULL,
    `status` ENUM('PLANNED', 'EATEN', 'SKIPPED') NOT NULL DEFAULT 'PLANNED',
    `food_log_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `meal_plans_food_log_id_key`(`food_log_id`),
    INDEX `meal_plans_user_id_date_idx`(`user_id`, `date`),
    INDEX `meal_plans_recipe_id_idx`(`recipe_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `meal_plans` ADD CONSTRAINT `meal_plans_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `meal_plans` ADD CONSTRAINT `meal_plans_recipe_id_fkey` FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
