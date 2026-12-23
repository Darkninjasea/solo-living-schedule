# Server version on Vercel

The full app with sign-in, as one Vercel Function (`api/index.js` → `server/src/vercel.ts`) with
the web app on Vercel's CDN and a MySQL-compatible database (TiDB Cloud Starter).

1. Connect a TiDB Cloud cluster to the Vercel project (it sets `TIDB_*` or `DATABASE_URL`).
2. Set `SESSION_SECRET`, `HEALTH_DATA_KEY`, `SETUP_TOKEN` and `CRON_SECRET` in the project.
3. Deploy. The build applies `database/migrations` (`server/src/scripts/migrate-vercel.ts`).

Differences from an always-running server:

- Reminders and automations run while someone uses the app, and once a day from Vercel's cron.
- Changes made by a partner appear within about a minute instead of at once.
- No automatic backup files: download backups by hand. Vercel limits a request to 4.5 MB, so
  restoring a larger backup needs a normal server.
- Request rate limits are counted per function instance; sign-in lockout is kept in the database.

The test suites run on MariaDB, not on TiDB.

## Email

Set `GMAIL_USER` (the address) and `GMAIL_APP_PASSWORD` (a Google app password) to send password
resets, email confirmations and partner invitations. `SMTP_URL` and `MAIL_FROM` work for any other
provider.
