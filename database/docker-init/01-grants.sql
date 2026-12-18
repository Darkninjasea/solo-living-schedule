-- Runs once when the Docker MySQL volume is first created (development only).
-- `prisma migrate dev` needs to create a shadow database, and the test suites create *_test databases.
GRANT ALL PRIVILEGES ON *.* TO 'sls'@'%';
FLUSH PRIVILEGES;
