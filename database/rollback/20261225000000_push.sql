-- Rolls back migration 20261225000000_push (phone alerts). Devices that turned alerts on are
-- forgotten; notifications themselves are kept.
--
--   mysql -u <user> -p <database> < database/rollback/20261225000000_push.sql

DROP INDEX `notifications_pushed_at_created_at_idx` ON `notifications`;
ALTER TABLE `notifications` DROP COLUMN `pushed_at`;
DROP TABLE `push_devices`;
DELETE FROM `_prisma_migrations` WHERE `migration_name` = '20261225000000_push';
