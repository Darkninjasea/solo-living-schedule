# Running SOLO LIVING SCHEDULE with XAMPP (Windows)

XAMPP's database is **MariaDB**, which speaks the same language as MySQL. The app's migrations
and every integration test run on MariaDB 10.11 (the V2 build was tested on it), and they avoid
features newer than MariaDB 10.4, the version in XAMPP 8.2.

## 1. Install

1. Install **XAMPP** from <https://www.apachefriends.org> (you only need MySQL; Apache is optional).
2. Install **Node.js 22 LTS** from <https://nodejs.org>.
3. Open the **XAMPP Control Panel** and press **Start** next to **MySQL**.

## 2. Create the database and its user

Open **Shell** in the XAMPP Control Panel and run `mysql -u root`, or use phpMyAdmin's SQL tab
(<http://localhost/phpmyadmin>). Choose your own password instead of `choose-a-strong-password`:

```sql
CREATE USER 'sls'@'localhost' IDENTIFIED BY 'choose-a-strong-password';
CREATE USER 'sls'@'127.0.0.1' IDENTIFIED BY 'choose-a-strong-password';
CREATE DATABASE solo_living_schedule CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- Development: the test suites create *_test databases, and Prisma's "migrate dev" a shadow one.
GRANT ALL PRIVILEGES ON *.* TO 'sls'@'localhost';
GRANT ALL PRIVILEGES ON *.* TO 'sls'@'127.0.0.1';
FLUSH PRIVILEGES;
```

XAMPP's `root` account has no password by default. If other people can reach your computer,
give it one (phpMyAdmin → User accounts).

## 3. Configure and start the app

In the project folder (Command Prompt):

```bat
copy .env.example .env
```

Edit `.env`:

```ini
DATABASE_URL=mysql://sls:choose-a-strong-password@127.0.0.1:3306/solo_living_schedule
TEST_DATABASE_URL=mysql://sls:choose-a-strong-password@127.0.0.1:3306/solo_living_schedule_test
SESSION_SECRET=<run: node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))">
```

Then:

```bat
npm install
npm run db:deploy
npm run db:generate
npm run dev
```

Open <http://127.0.0.1:5173>. The first account you create is the server's administrator.

## 4. Two people, two devices

Your partner signs in from their own phone or computer, so the app must be reachable from it:

- **Same Wi-Fi:** set `HOST=0.0.0.0` and `SERVE_WEB_DIST=true` in `.env`, build once
  (`npm run build`), start with `npm start`, and open `http://<your-computer's-IP>:4000` on the
  other device. Allow Node.js through Windows Firewall when asked.
- **Anywhere:** put the server online (see [DEPLOYMENT.md](DEPLOYMENT.md)) and set `APP_URL` so
  emailed links point to it.

## Email (optional)

Email confirmation, password reset by email and emailed invitations need `SMTP_URL` (see
`.env.example`). Without it the app works fully: invitation links are shown to you to send
yourself, and confirmation or reset links are written to the server's console window.

## Troubleshooting

- **"Access denied for user 'sls'"**: the password in `DATABASE_URL` doesn't match, or the user
  was created for a different host. Create it for both `localhost` and `127.0.0.1` as above.
- **Port 3306 in use**: another MySQL is running. Stop it, or change XAMPP's port and the port
  in `DATABASE_URL`.
- **`npm run db:deploy` can't download the Prisma engine**: it needs internet access the first
  time.
