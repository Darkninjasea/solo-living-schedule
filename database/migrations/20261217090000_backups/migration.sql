-- Phase 8: backup and restore.
-- These two tables describe backups and their settings; they are never inside a backup, so a
-- restore can't change the consent or the list of files on disk.

CREATE TABLE `backup_settings` (
    `id` TINYINT UNSIGNED NOT NULL DEFAULT 1,
    `auto_enabled` BOOLEAN NOT NULL DEFAULT TRUE,
    `include_sensitive` BOOLEAN NOT NULL DEFAULT FALSE,
    `sensitive_consent_at` DATETIME(3) NULL,
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `backup_records` (
    `id` CHAR(36) NOT NULL,
    `kind` ENUM('DAILY', 'WEEKLY') NOT NULL,
    `local_date` DATE NOT NULL,
    `file_name` VARCHAR(191) NOT NULL,
    `size_bytes` INTEGER UNSIGNED NOT NULL,
    `includes_sensitive` BOOLEAN NOT NULL,
    `row_count` INTEGER UNSIGNED NOT NULL,
    `status` ENUM('VERIFIED', 'FAILED', 'DELETED') NOT NULL,
    `error` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `verified_at` DATETIME(3) NULL,

    UNIQUE INDEX `backup_records_kind_local_date_key`(`kind`, `local_date`),
    UNIQUE INDEX `backup_records_file_name_key`(`file_name`),
    INDEX `backup_records_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
