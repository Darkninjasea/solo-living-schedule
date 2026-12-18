-- Rolls back migration 20261219010000_v2_accounts (V2 accounts). Take a backup first.
-- Removes usernames, profile photos and dates of birth, pending verification and reset links,
-- and the Solo/Partner workspace type. Accounts created after V2 stay and can still sign in
-- with their email. Deploy the application version from before V2 together with this rollback.
--
--   mysql -u <user> -p <database> < database/rollback/20261219010000_v2_accounts.sql

DROP TABLE IF EXISTS `password_resets`;
DROP TABLE IF EXISTS `email_verifications`;
DROP TABLE IF EXISTS `user_profiles`;
ALTER TABLE `partner_invitations` DROP COLUMN `email_sent_at`, DROP COLUMN `delivery`;
ALTER TABLE `shared_workspaces` DROP COLUMN `name`, DROP COLUMN `type`;
DROP INDEX `users_username_key` ON `users`;
ALTER TABLE `users` DROP COLUMN `setup_completed_at`, DROP COLUMN `email_verified_at`, DROP COLUMN `username`;
DELETE FROM `_prisma_migrations` WHERE `migration_name` = '20261219010000_v2_accounts';
