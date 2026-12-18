-- Shared partner workspace (P2–P5): who created, edited and is assigned each schedule and task,
-- activity status and priority, per-occurrence progress, notification actors and preferences,
-- assistant notes, shared messages and reactions.
-- Rollback: see docs/DATABASE.md ("Rolling back the partner system").

-- AlterTable
ALTER TABLE `schedules`
    ADD COLUMN `status` ENUM('PENDING', 'COMPLETED', 'POSTPONED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    ADD COLUMN `priority` ENUM('LOW', 'MEDIUM', 'HIGH', 'URGENT') NOT NULL DEFAULT 'MEDIUM',
    ADD COLUMN `created_by_id` CHAR(36) NULL,
    ADD COLUMN `updated_by_id` CHAR(36) NULL,
    ADD COLUMN `assignee_id` CHAR(36) NULL;

-- AlterTable
ALTER TABLE `tasks`
    ADD COLUMN `created_by_id` CHAR(36) NULL,
    ADD COLUMN `updated_by_id` CHAR(36) NULL,
    ADD COLUMN `assignee_id` CHAR(36) NULL,
    ADD COLUMN `completed_by_id` CHAR(36) NULL;

-- Existing records were made by their owner.
UPDATE `schedules` SET `created_by_id` = `user_id`, `updated_by_id` = `user_id`;
UPDATE `tasks` SET `created_by_id` = `user_id`, `updated_by_id` = `user_id`,
    `completed_by_id` = IF(`completed_at` IS NULL, NULL, `user_id`);

-- AlterTable
ALTER TABLE `notifications` MODIFY `type` ENUM('EVENT_REMINDER', 'ROUTINE_REMINDER', 'TASK_REMINDER', 'TASK_OVERDUE', 'BUDGET_ALERT', 'BILL_REMINDER', 'BILL_OVERDUE', 'SAVINGS_MILESTONE', 'INVENTORY_ALERT', 'CHORE_REMINDER', 'SLEEP_REMINDER', 'HEALTH_REMINDER', 'AUTOMATION', 'SCHEDULE_CHANGE', 'TASK_UPDATE', 'NOTE_POSTED', 'MESSAGE_RECEIVED', 'DEADLINE_SOON') NOT NULL,
    ADD COLUMN `actor_id` CHAR(36) NULL;

-- AlterTable
ALTER TABLE `user_settings` ADD COLUMN `notification_preferences` JSON NULL;

-- CreateTable
CREATE TABLE `schedule_occurrence_states` (
    `id` CHAR(36) NOT NULL,
    `schedule_id` CHAR(36) NOT NULL,
    `original_start` DATETIME(3) NOT NULL,
    `status` ENUM('PENDING', 'COMPLETED', 'POSTPONED', 'CANCELLED') NOT NULL,
    `updated_by_id` CHAR(36) NULL,
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `schedule_occurrence_states_updated_by_id_idx`(`updated_by_id`),
    UNIQUE INDEX `schedule_occurrence_states_schedule_id_original_start_key`(`schedule_id`, `original_start`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `assistant_notes` (
    `id` CHAR(36) NOT NULL,
    `workspace_id` CHAR(36) NOT NULL,
    `author_id` CHAR(36) NOT NULL,
    `kind` ENUM('MESSAGE', 'SUGGESTION', 'REMINDER', 'INSTRUCTION', 'JOURNAL') NOT NULL,
    `title` VARCHAR(120) NULL,
    `body` TEXT NOT NULL,
    `important` BOOLEAN NOT NULL DEFAULT false,
    `pinned` BOOLEAN NOT NULL DEFAULT false,
    `status` ENUM('OPEN', 'DONE', 'ACCEPTED', 'DECLINED') NOT NULL DEFAULT 'OPEN',
    `schedule_id` CHAR(36) NULL,
    `task_id` CHAR(36) NULL,
    `resolved_by_id` CHAR(36) NULL,
    `resolved_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `assistant_notes_workspace_id_created_at_idx`(`workspace_id`, `created_at`),
    INDEX `assistant_notes_author_id_idx`(`author_id`),
    INDEX `assistant_notes_resolved_by_id_idx`(`resolved_by_id`),
    INDEX `assistant_notes_schedule_id_idx`(`schedule_id`),
    INDEX `assistant_notes_task_id_idx`(`task_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shared_messages` (
    `id` CHAR(36) NOT NULL,
    `workspace_id` CHAR(36) NOT NULL,
    `author_id` CHAR(36) NOT NULL,
    `thread_type` ENUM('GENERAL', 'SCHEDULE', 'TASK', 'NOTE') NOT NULL,
    `thread_id` CHAR(36) NULL,
    `body` TEXT NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `edited_at` DATETIME(3) NULL,

    INDEX `shared_messages_thread_idx`(`workspace_id`, `thread_type`, `thread_id`, `created_at`),
    INDEX `shared_messages_author_id_idx`(`author_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `message_reactions` (
    `id` CHAR(36) NOT NULL,
    `message_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `emoji` VARCHAR(16) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `message_reactions_user_id_idx`(`user_id`),
    UNIQUE INDEX `message_reactions_message_id_user_id_emoji_key`(`message_id`, `user_id`, `emoji`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `schedules_created_by_id_idx` ON `schedules`(`created_by_id`);
CREATE INDEX `schedules_updated_by_id_idx` ON `schedules`(`updated_by_id`);
CREATE INDEX `schedules_assignee_id_idx` ON `schedules`(`assignee_id`);
CREATE INDEX `tasks_created_by_id_idx` ON `tasks`(`created_by_id`);
CREATE INDEX `tasks_updated_by_id_idx` ON `tasks`(`updated_by_id`);
CREATE INDEX `tasks_assignee_id_idx` ON `tasks`(`assignee_id`);
CREATE INDEX `tasks_completed_by_id_idx` ON `tasks`(`completed_by_id`);
CREATE INDEX `notifications_actor_id_idx` ON `notifications`(`actor_id`);

-- AddForeignKey
ALTER TABLE `schedules` ADD CONSTRAINT `schedules_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `schedules` ADD CONSTRAINT `schedules_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `schedules` ADD CONSTRAINT `schedules_assignee_id_fkey` FOREIGN KEY (`assignee_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_assignee_id_fkey` FOREIGN KEY (`assignee_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_completed_by_id_fkey` FOREIGN KEY (`completed_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_actor_id_fkey` FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `schedule_occurrence_states` ADD CONSTRAINT `schedule_occurrence_states_schedule_id_fkey` FOREIGN KEY (`schedule_id`) REFERENCES `schedules`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `schedule_occurrence_states` ADD CONSTRAINT `schedule_occurrence_states_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `assistant_notes` ADD CONSTRAINT `assistant_notes_workspace_id_fkey` FOREIGN KEY (`workspace_id`) REFERENCES `shared_workspaces`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `assistant_notes` ADD CONSTRAINT `assistant_notes_author_id_fkey` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `assistant_notes` ADD CONSTRAINT `assistant_notes_resolved_by_id_fkey` FOREIGN KEY (`resolved_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `assistant_notes` ADD CONSTRAINT `assistant_notes_schedule_id_fkey` FOREIGN KEY (`schedule_id`) REFERENCES `schedules`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `assistant_notes` ADD CONSTRAINT `assistant_notes_task_id_fkey` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `shared_messages` ADD CONSTRAINT `shared_messages_workspace_id_fkey` FOREIGN KEY (`workspace_id`) REFERENCES `shared_workspaces`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `shared_messages` ADD CONSTRAINT `shared_messages_author_id_fkey` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `message_reactions` ADD CONSTRAINT `message_reactions_message_id_fkey` FOREIGN KEY (`message_id`) REFERENCES `shared_messages`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `message_reactions` ADD CONSTRAINT `message_reactions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
