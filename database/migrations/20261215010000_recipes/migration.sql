-- CreateTable
CREATE TABLE `recipes` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `description` TEXT NULL,
    `category` VARCHAR(32) NOT NULL,
    `difficulty` ENUM('BEGINNER', 'INTERMEDIATE', 'ADVANCED') NOT NULL DEFAULT 'BEGINNER',
    `servings` SMALLINT UNSIGNED NOT NULL,
    `prep_minutes` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    `cook_minutes` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    `temperature` VARCHAR(40) NULL,
    `equipment` JSON NOT NULL,
    `safety_notes` TEXT NULL,
    `favorite` BOOLEAN NOT NULL DEFAULT false,
    `kcal` INTEGER UNSIGNED NULL,
    `protein_tenths` INTEGER UNSIGNED NULL,
    `carbs_tenths` INTEGER UNSIGNED NULL,
    `fat_tenths` INTEGER UNSIGNED NULL,
    `fiber_tenths` INTEGER UNSIGNED NULL,
    `nutrition_source` ENUM('LABEL', 'ESTIMATE') NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `recipes_user_id_name_idx`(`user_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recipe_ingredients` (
    `id` CHAR(36) NOT NULL,
    `recipe_id` CHAR(36) NOT NULL,
    `position` SMALLINT UNSIGNED NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `quantity` DECIMAL(10, 3) NULL,
    `unit` VARCHAR(16) NULL,
    `note` VARCHAR(80) NULL,
    `estimated_cost` DECIMAL(15, 2) NULL,

    INDEX `recipe_ingredients_recipe_id_position_idx`(`recipe_id`, `position`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recipe_steps` (
    `id` CHAR(36) NOT NULL,
    `recipe_id` CHAR(36) NOT NULL,
    `position` SMALLINT UNSIGNED NOT NULL,
    `text` TEXT NOT NULL,
    `timer_minutes` SMALLINT UNSIGNED NULL,

    INDEX `recipe_steps_recipe_id_position_idx`(`recipe_id`, `position`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `recipes` ADD CONSTRAINT `recipes_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recipe_ingredients` ADD CONSTRAINT `recipe_ingredients_recipe_id_fkey` FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recipe_steps` ADD CONSTRAINT `recipe_steps_recipe_id_fkey` FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
