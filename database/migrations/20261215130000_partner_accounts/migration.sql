-- Shared partner workspace (P1): workspaces, the owner–partner relationship, invitations and
-- per-workspace permissions. Rollback: see docs/DATABASE.md ("Rolling back the partner system").

-- CreateTable
CREATE TABLE `shared_workspaces` (
    `id` CHAR(36) NOT NULL,
    `owner_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `shared_workspaces_owner_id_key`(`owner_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `workspace_members` (
    `id` CHAR(36) NOT NULL,
    `workspace_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `role` ENUM('OWNER', 'PARTNER') NOT NULL DEFAULT 'PARTNER',
    `status` ENUM('ACTIVE', 'REVOKED') NOT NULL DEFAULT 'ACTIVE',
    `active_slot` BOOLEAN NULL,
    `joined_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `revoked_at` DATETIME(3) NULL,

    UNIQUE INDEX `workspace_members_user_id_key`(`user_id`),
    UNIQUE INDEX `workspace_members_workspace_id_active_slot_key`(`workspace_id`, `active_slot`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `partner_invitations` (
    `id` CHAR(36) NOT NULL,
    `workspace_id` CHAR(36) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `name` VARCHAR(80) NULL,
    `token_hash` CHAR(64) NOT NULL,
    `created_by_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expires_at` DATETIME(3) NOT NULL,
    `accepted_at` DATETIME(3) NULL,
    `accepted_user_id` CHAR(36) NULL,
    `revoked_at` DATETIME(3) NULL,

    UNIQUE INDEX `partner_invitations_token_hash_key`(`token_hash`),
    INDEX `partner_invitations_workspace_id_created_at_idx`(`workspace_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `role_permissions` (
    `id` CHAR(36) NOT NULL,
    `workspace_id` CHAR(36) NOT NULL,
    `role` ENUM('OWNER', 'PARTNER') NOT NULL,
    `permission` VARCHAR(40) NOT NULL,
    `allowed` BOOLEAN NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `role_permissions_workspace_id_role_permission_key`(`workspace_id`, `role`, `permission`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `shared_workspaces` ADD CONSTRAINT `shared_workspaces_owner_id_fkey` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `workspace_members` ADD CONSTRAINT `workspace_members_workspace_id_fkey` FOREIGN KEY (`workspace_id`) REFERENCES `shared_workspaces`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `workspace_members` ADD CONSTRAINT `workspace_members_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `partner_invitations` ADD CONSTRAINT `partner_invitations_workspace_id_fkey` FOREIGN KEY (`workspace_id`) REFERENCES `shared_workspaces`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `role_permissions` ADD CONSTRAINT `role_permissions_workspace_id_fkey` FOREIGN KEY (`workspace_id`) REFERENCES `shared_workspaces`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
