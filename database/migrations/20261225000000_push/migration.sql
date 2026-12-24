-- Phone and computer alerts (Web Push). One row per browser that turned alerts on, tied to its
-- sign-in: signing out, or the session ending, removes it, so a signed-out device gets nothing.
-- `pushed_at` marks a notification as handed to the push service (each is sent at most once).
-- Rollback: database/rollback/20261225000000_push.sql.

CREATE TABLE `push_devices` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `session_id` CHAR(36) NOT NULL,
    `endpoint_hash` CHAR(64) NOT NULL,
    `endpoint` VARCHAR(1024) NOT NULL,
    `p256dh` VARCHAR(120) NOT NULL,
    `auth_secret` VARCHAR(40) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `last_sent_at` DATETIME(3) NULL,

    UNIQUE INDEX `push_devices_endpoint_hash_key`(`endpoint_hash`),
    INDEX `push_devices_user_id_idx`(`user_id`),
    INDEX `push_devices_session_id_idx`(`session_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `push_devices` ADD CONSTRAINT `push_devices_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `push_devices` ADD CONSTRAINT `push_devices_session_id_fkey` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `notifications` ADD COLUMN `pushed_at` DATETIME(3) NULL;
CREATE INDEX `notifications_pushed_at_created_at_idx` ON `notifications`(`pushed_at`, `created_at`);
