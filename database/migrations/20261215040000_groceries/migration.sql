-- AlterTable
ALTER TABLE `notifications` MODIFY `type` ENUM('EVENT_REMINDER', 'ROUTINE_REMINDER', 'TASK_REMINDER', 'TASK_OVERDUE', 'BUDGET_ALERT', 'BILL_REMINDER', 'BILL_OVERDUE', 'SAVINGS_MILESTONE', 'INVENTORY_ALERT', 'CHORE_REMINDER') NOT NULL;

-- CreateTable
CREATE TABLE `shopping_lists` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `notes` VARCHAR(300) NULL,
    `completed_at` DATETIME(3) NULL,
    `transaction_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `shopping_lists_transaction_id_key`(`transaction_id`),
    INDEX `shopping_lists_user_id_created_at_idx`(`user_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shopping_items` (
    `id` CHAR(36) NOT NULL,
    `list_id` CHAR(36) NOT NULL,
    `position` SMALLINT UNSIGNED NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `quantity` DECIMAL(10, 3) NULL,
    `unit` VARCHAR(16) NULL,
    `estimated_price` DECIMAL(15, 2) NULL,
    `actual_price` DECIMAL(15, 2) NULL,
    `purchased` BOOLEAN NOT NULL DEFAULT false,
    `location` ENUM('PANTRY', 'FRIDGE', 'FREEZER', 'HOUSEHOLD') NOT NULL DEFAULT 'PANTRY',
    `note` VARCHAR(200) NULL,

    INDEX `shopping_items_list_id_position_idx`(`list_id`, `position`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `inventory_items` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `location` ENUM('PANTRY', 'FRIDGE', 'FREEZER', 'HOUSEHOLD') NOT NULL,
    `quantity` DECIMAL(10, 3) NOT NULL,
    `unit` VARCHAR(16) NULL,
    `low_stock_at` DECIMAL(10, 3) NULL,
    `expires_on` DATE NULL,
    `notes` VARCHAR(300) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `inventory_items_user_id_location_idx`(`user_id`, `location`),
    INDEX `inventory_items_user_id_expires_on_idx`(`user_id`, `expires_on`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `inventory_usage` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `item_id` CHAR(36) NOT NULL,
    `change` DECIMAL(10, 3) NOT NULL,
    `reason` ENUM('USED', 'COOKED', 'DISCARDED', 'ADDED', 'PURCHASED', 'ADJUSTED') NOT NULL,
    `note` VARCHAR(200) NULL,
    `date` DATE NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `inventory_usage_item_id_created_at_idx`(`item_id`, `created_at`),
    INDEX `inventory_usage_user_id_date_idx`(`user_id`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `shopping_lists` ADD CONSTRAINT `shopping_lists_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `shopping_lists` ADD CONSTRAINT `shopping_lists_transaction_id_fkey` FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `shopping_items` ADD CONSTRAINT `shopping_items_list_id_fkey` FOREIGN KEY (`list_id`) REFERENCES `shopping_lists`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inventory_items` ADD CONSTRAINT `inventory_items_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inventory_usage` ADD CONSTRAINT `inventory_usage_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inventory_usage` ADD CONSTRAINT `inventory_usage_item_id_fkey` FOREIGN KEY (`item_id`) REFERENCES `inventory_items`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
