-- SOLO LIVING SCHEDULE V2, phase 1: open sign-up, usernames, profiles, email verification,
-- password reset by email, Solo or Partner workspaces, and invitations sent by email.
-- Rollback: database/rollback/20261219010000_v2_accounts.sql.

-- AlterTable: usernames, verified email and the setup wizard. Accounts created before V2 count
-- as verified and set up, so nobody already using the app is sent back through sign-up.
ALTER TABLE `users`
    ADD COLUMN `username` VARCHAR(30) NULL,
    ADD COLUMN `email_verified_at` DATETIME(3) NULL,
    ADD COLUMN `setup_completed_at` DATETIME(3) NULL;
UPDATE `users` SET `email_verified_at` = `created_at`, `setup_completed_at` = `created_at`;
CREATE UNIQUE INDEX `users_username_key` ON `users`(`username`);

-- CreateTable: profile details kept apart from sign-in data.
CREATE TABLE `user_profiles` (
    `user_id` CHAR(36) NOT NULL,
    `date_of_birth` DATE NULL,
    `avatar` MEDIUMBLOB NULL,
    `avatar_type` VARCHAR(20) NULL,
    `avatar_updated_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: one-use email verification links; only the token's SHA-256 is stored.
CREATE TABLE `email_verifications` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expires_at` DATETIME(3) NOT NULL,
    `used_at` DATETIME(3) NULL,

    UNIQUE INDEX `email_verifications_token_hash_key`(`token_hash`),
    INDEX `email_verifications_user_id_created_at_idx`(`user_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: one-use password reset links (one hour); only the token's SHA-256 is stored.
CREATE TABLE `password_resets` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expires_at` DATETIME(3) NOT NULL,
    `used_at` DATETIME(3) NULL,
    `ip_address` VARCHAR(45) NULL,

    UNIQUE INDEX `password_resets_token_hash_key`(`token_hash`),
    INDEX `password_resets_user_id_created_at_idx`(`user_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AlterTable: Solo or Partner workspace, and its name.
ALTER TABLE `shared_workspaces`
    ADD COLUMN `type` ENUM('SOLO', 'PARTNER') NOT NULL DEFAULT 'SOLO',
    ADD COLUMN `name` VARCHAR(80) NULL;
UPDATE `shared_workspaces` w SET w.`type` = 'PARTNER'
 WHERE EXISTS (SELECT 1 FROM `workspace_members` m WHERE m.`workspace_id` = w.`id`)
    OR EXISTS (SELECT 1 FROM `partner_invitations` i WHERE i.`workspace_id` = w.`id`);

-- AlterTable: how an invitation was delivered.
ALTER TABLE `partner_invitations`
    ADD COLUMN `delivery` ENUM('LINK', 'EMAIL') NOT NULL DEFAULT 'LINK',
    ADD COLUMN `email_sent_at` DATETIME(3) NULL;

-- AddForeignKey
ALTER TABLE `user_profiles` ADD CONSTRAINT `user_profiles_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `email_verifications` ADD CONSTRAINT `email_verifications_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `password_resets` ADD CONSTRAINT `password_resets_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
