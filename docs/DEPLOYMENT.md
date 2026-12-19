# Deployment

SOLO LIVING SCHEDULE is one Node.js process (the API, which also serves the web app) and a
MySQL 8 database. The Windows app is a window onto the same server, so deploying the server
is all that is needed for the web, the desktop app and the shared partner workspace.

## What the server needs

| Need                             | Why                                                                                                                                                                                                                                                                    |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A process that is always running | Reminders, automations, session cleanup and automatic backups run on timers inside the process. Live updates for the partner workspace use a long-lived connection (server-sent events). A host that puts the app to sleep when nobody is visiting stops all of these. |
| MySQL 8                          | The schema uses MySQL 8 features (JSON columns, `utf8mb4`, foreign keys). Another engine (PostgreSQL) needs a port of the schema.                                                                                                                                      |
| A disk that survives restarts    | Automatic backups are written to `BACKUP_DIR`. On a host whose disk is wiped on every restart, they are lost.                                                                                                                                                          |
| HTTPS                            | Sign-in cookies are marked `Secure` in production, and the browser only allows the offline app (service worker) and notifications over HTTPS.                                                                                                                          |
| About 1 GB of memory or more     | The production server used about 220 MB in testing; MySQL 8 with default settings used about 750 MB on the test machine. A 1 GB machine works with swap and the small-server settings below.                                                                           |

## Recommended free host: Oracle Cloud Always Free

Researched on 16 December 2026. Free plans change often, so check the provider's own page
before you start.

Oracle Cloud's Always Free tier is the only free option found that meets every need above
without a time limit:

- Arm (Ampere A1) virtual machines: Oracle's documentation now gives Always Free accounts
  2 OCPUs and 12 GB of memory in total (it was 4 OCPUs and 24 GB until mid-2026). One
  machine with 1 OCPU and 6 GB is plenty for this app.
- Two small AMD machines (1 GB of memory each), 200 GB of disk in total and 10 TB of
  outbound traffic a month.
- The machine runs all the time and keeps its disk, so jobs, live updates and backups work.

Things to know before choosing it:

- **The machine can be stopped if Oracle considers it idle.** Oracle's rule: over 7 days, CPU
  (95th percentile), network and memory (Arm machines only) all below 20%. A personal app
  with one or two users can look idle. If it is stopped, start it again from the Oracle
  console; the disk and the data are kept. Upgrading the account to Pay As You Go keeps
  Always Free resources free and is what Oracle's notices suggest for avoiding reclamation,
  but it puts a card on file: set a budget alert of a small amount if you do. A free uptime
  monitor that checks `https://<your-site>/api/v1/system/health` tells you when it is down.
- **Arm capacity is sometimes unavailable** in busy regions ("Out of host capacity"). Your
  home region is chosen at sign-up and cannot be changed, and Always Free machines must be in
  it. Retry later, or use one of the 1 GB AMD machines with the small-server settings below.
- Oracle also offers a free managed MySQL (HeatWave, 50 GB). It is not needed here: the
  compose file runs MySQL on the same machine, which keeps everything in one place.

### The quick way: a setup script that runs by itself

`scripts/install-server.sh` does steps 1.4 to 5 below on its own: it opens the machine's
firewall, keeps the Duck DNS address pointed at the machine, installs Docker, downloads the
app from the `source` branch, makes new random secrets, starts everything and waits until the
app answers. Nothing has to be typed on the server.

1. Get a Duck DNS subdomain and copy your Duck DNS token (step 2 below; the IP can stay blank).
2. Create the instance as in step 1 below. Before **Create**, open **Show advanced options →
   Management → Initialization script → Paste cloud-init script**, and paste, with your own
   three values:

   ```bash
   #!/bin/bash
   export SLS_SITE=mysls.duckdns.org
   export SLS_DUCKDNS_TOKEN=your-duck-dns-token
   export SLS_SETUP_CODE=a-code-you-make-up-16-or-more-letters
   curl -fsSL https://raw.githubusercontent.com/Darkninjasea/solo-living-schedule/source/scripts/install-server.sh -o /root/install-sls.sh
   bash /root/install-sls.sh
   ```

3. Open ports 80 and 443 in the subnet's security list (step 1.3 below).
4. Wait about 15 minutes, open `https://mysls.duckdns.org`, and create the owner account with
   your setup code. Sign-up is then closed to everyone else (`REGISTRATION=invite-only`): a
   partner joins through your invitation.

The script logs to `/var/log/sls-install.log`, keeps the settings in
`/opt/solo-living-schedule/.env` (copy `HEALTH_DATA_KEY` and `BACKUP_KEY` somewhere safe), and
installs `sudo sls-update` to update the app later. Running it again keeps the settings and data.

The database is MariaDB 10.11, the engine the test suites run against. It speaks the MySQL
protocol, so `DATABASE_URL` stays `mysql://`.

### Step by step

**1. Create the machine**

1. Sign up at cloud.oracle.com. Pick the home region nearest you (for the Philippines,
   Singapore is usually closest).
2. Compute → Instances → Create instance.
   - Image: Canonical Ubuntu 24.04.
   - Shape: Ampere → `VM.Standard.A1.Flex`, 1 OCPU, 6 GB memory.
   - Networking: create a new virtual cloud network with a public subnet, and assign a
     public IPv4 address.
   - SSH keys: upload your public key, or download the generated key pair and keep it safe.
   - Boot volume: the default (about 50 GB) is fine.
3. Open the web ports. In the instance's subnet → Security list → Add ingress rules: source
   `0.0.0.0/0`, TCP, destination ports `80` and `443`.
4. Connect: `ssh ubuntu@<public-ip>`. Oracle's Ubuntu images also block ports in the
   machine's own firewall, so open them there too:

   ```bash
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
   sudo netfilter-persistent save
   ```

**2. Get a name for the site (free)**

HTTPS needs a domain name. If you don't own one, Duck DNS gives free subdomains:

1. Sign in at duckdns.org, add a subdomain (for example `mysls`) and set its IP to the
   machine's public IP.
2. Your site is then `mysls.duckdns.org`. Caddy, included in the compose file, gets a free
   Let's Encrypt certificate for it automatically.

If you own a domain, add an `A` record pointing to the public IP instead.

**3. Install Docker**

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu
exit   # sign in again so the group change applies
```

**4. Copy the app and configure it**

From your computer:

```bash
scp solo-living-schedule.zip ubuntu@<public-ip>:~
```

On the server:

```bash
sudo apt-get install -y unzip
unzip solo-living-schedule.zip -d solo-living-schedule && cd solo-living-schedule
cp .env.production.example .env
```

Generate the secrets and put them in `.env` (run each line and paste the output):

```bash
openssl rand -hex 32      # SESSION_SECRET
openssl rand -base64 32   # HEALTH_DATA_KEY
openssl rand -base64 32   # BACKUP_KEY
openssl rand -hex 24      # SETUP_TOKEN
openssl rand -hex 24      # MYSQL_PASSWORD
openssl rand -hex 24      # MYSQL_ROOT_PASSWORD
```

Edit `.env` (`nano .env`) and fill in every value:

```ini
SITE_ADDRESS=mysls.duckdns.org
MYSQL_PASSWORD=...
MYSQL_ROOT_PASSWORD=...
SESSION_SECRET=...
HEALTH_DATA_KEY=...
BACKUP_KEY=...
SETUP_TOKEN=...
APP_TIMEZONE=Asia/Manila
```

The compose file sets `DATABASE_URL`, the address and port, secure cookies, `TRUST_PROXY`,
the web app and the backup folder itself, and these win over anything in `.env`.

**Store `HEALTH_DATA_KEY` and `BACKUP_KEY` somewhere safe outside the server** (a password
manager). Without `HEALTH_DATA_KEY`, encrypted health and sleep notes cannot be read; without
`BACKUP_KEY`, the server's automatic backups cannot be opened. Backups you download
yourself are protected by your own passphrase instead.

**5. Start it**

```bash
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml logs -f app   # Ctrl+C to stop watching
```

The first build takes several minutes. On every start the app applies any new database
migrations, then listens. Open `https://mysls.duckdns.org`, and create the owner account
with the `SETUP_TOKEN` you set. Public sign-up closes once the owner exists.

**6. Connect the Windows app**

Install the Windows app (see [DESKTOP.md](DESKTOP.md)) and enter `https://mysls.duckdns.org`
on its first screen.

### Updating

Copy the new zip to the server, unzip it over the old folder (your `.env` is not in the zip,
so it is kept), then:

```bash
docker compose -f docker-compose.prod.yml up -d --build
```

Download a backup first (Backup → Download a backup) in case you need to go back.

### Backups on this host

Automatic backups are kept on the same machine (the `backups` volume). They protect against
mistakes, not against losing the machine. Download a passphrase-protected backup to your own
computer regularly: see [BACKUP.md](BACKUP.md).

## Second choice: Google Cloud e2-micro

Google Cloud's free tier includes one e2-micro machine a month in three US regions (Oregon,
Iowa, South Carolina) with 30 GB of disk. It runs all the time, but it has only 1 GB of
memory and is far from Asia. To fit, add swap and use the small-server
settings:

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

docker compose -f docker-compose.prod.yml -f docker-compose.small.yml up -d --build
```

`docker-compose.small.yml` turns off MySQL's performance schema, gives it a 128 MB buffer
pool and caps Node's memory. The rest of the steps match the Oracle guide (open ports 80
and 443 in the VPC firewall; there is no extra iptables step on Google's images).

## Free hosts that don't fit this app

| Host                      | Why not                                                                                                                                                                                                        |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Render (free web service) | Sleeps after 15 minutes without traffic and takes about a minute to wake, so reminders, automations and backups stop; its disk is wiped on restart; the free database is PostgreSQL and expires after 30 days. |
| Koyeb (free instance)     | Sleeps after an hour without traffic and this can't be turned off; 512 MB of memory and 0.1 CPU; no volume; the free database is PostgreSQL with 5 hours of compute a month.                                   |
| Aiven (free MySQL)        | Retired: no new free MySQL services since 6 November 2026, and existing ones are deleted on 21 December 2026.                                                                                                  |
| TiDB Cloud Starter        | A free MySQL-compatible database, but not MySQL 8 itself; the backup restore, foreign keys and schema checks here have not been tested against it, and the app server would still need a host.                 |

## Any server with Docker

The same compose file works on any Linux server with Docker (a paid VPS, a home server):

```bash
cp .env.production.example .env    # fill in every value
docker compose -f docker-compose.prod.yml up -d --build
```

- `mysql`: MySQL 8.0 with its data in the `mysql-data` volume.
- `app`: the image from `Dockerfile` (Node 22). It runs `prisma migrate deploy`, then the
  server, which serves the API under `/api/v1` and the web app. Automatic backups go to the
  `backups` volume.
- `caddy`: HTTPS for `SITE_ADDRESS`, forwarding to the app. Certificates are kept in the
  `caddy-data` volume.

To use a managed MySQL 8 instead, run only the image:

```bash
docker build -t solo-living-schedule .
docker run -d --restart unless-stopped --env-file .env -p 127.0.0.1:4000:4000 \
  -e DATABASE_URL='mysql://user:password@db-host:3306/solo_living_schedule?ssl=true' \
  -e TRUST_PROXY=1 -v sls-backups:/app/backups solo-living-schedule
```

Use a `.env` made from `.env.production.example`: the image's own settings (address `0.0.0.0`,
port 4000, serving the web app) only hold when `.env` doesn't override them, and the
development `.env.example` does.

and put your own HTTPS proxy in front of port 4000.

## Without Docker

```bash
npm ci
npm run build
npm run db:deploy                 # applies database/migrations
NODE_ENV=production SERVE_WEB_DIST=true node server/dist/index.js
```

Run the last line under a service manager (systemd, pm2) so it restarts, and put an HTTPS
proxy in front of it.

## Environment settings for production

| Setting                                                                                     | Required               | Notes                                                                                          |
| ------------------------------------------------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                                              | yes                    | `mysql://user:password@host:3306/database`; add `?ssl=true` for a database on another machine. |
| `SESSION_SECRET`                                                                            | yes                    | At least 32 random characters.                                                                 |
| `HEALTH_DATA_KEY`                                                                           | yes                    | 32 random bytes, base64. Encrypts health and sleep notes. Never change it once data exists.    |
| `BACKUP_KEY`                                                                                | for automatic backups  | 32 random bytes, base64. Without it, automatic backups are off; downloaded backups still work. |
| `SETUP_TOKEN`                                                                               | strongly recommended   | Needed to create the owner account, so nobody else can claim a new install.                    |
| `TRUST_PROXY`                                                                               | behind a proxy         | `1` when one proxy (Caddy, Nginx) sits in front.                                               |
| `SERVE_WEB_DIST`                                                                            | yes, for one server    | `true` serves the web app from the API process.                                                |
| `CORS_ORIGINS`                                                                              | only for a split setup | Needed only if the web app is served from a different address than the API.                    |
| `APP_TIMEZONE`, `APP_CURRENCY`                                                              | no                     | Default `Asia/Manila` and `PHP`.                                                               |
| `BACKUP_DIR`, `BACKUP_HOUR`, `BACKUP_WEEKLY_DAY`, `BACKUP_KEEP_DAILY`, `BACKUP_KEEP_WEEKLY` | no                     | Where and when automatic backups run, and how many are kept.                                   |
| `AI_PROVIDER`, `ANTHROPIC_API_KEY`, `AI_MODEL`                                              | no                     | Optional AI features. The app works fully without them. The key stays on the server.           |

`COOKIE_SECURE=false` is refused in production. See `.env.example` for every setting.

### V2 settings

| Setting                 | Needed               | Notes                                                                                                                                      |
| ----------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `APP_URL`               | yes, for email links | The site's address, `https://…`. Invitation and password-reset links are built from it.                                                    |
| `SMTP_URL`, `MAIL_FROM` | recommended          | `smtps://user:pass@host:465`. Without them invitations show a link to copy, and a forgotten password needs `npm run owner:reset-password`. |
| `REGISTRATION`          | recommended          | `invite-only` once both of you have accounts; `open` lets anyone who reaches the site sign up.                                             |

## Before going live: `npm run preflight`

Run it on the server, in the project folder, with the production `.env`:

```bash
npm run preflight
```

It checks the settings (production mode, secure cookies, `HEALTH_DATA_KEY`, `BACKUP_KEY`,
`APP_URL` over HTTPS, email, sign-up, the built web app) and the database (reachable, every
migration applied, the owner account), prints OK, WARN or FAIL for each, and exits with 1 if
anything failed. It changes nothing. Fix each FAIL; each WARN says what you'd be without.

Updating an existing server to V2: take a backup, then `npm ci`, `npm run build`,
`npm run db:deploy` (it applies the four V2 migrations in order), `npm run preflight`, and
restart. Each V2 migration has a rollback script in `database/rollback/`.

## Checklist after deploying

- `https://<site>/api/v1/system/health` answers `"status":"ok"` with `"database":"up"`.
- The owner account exists, and the sign-up page no longer offers a new account.
- Backup → Automatic backups shows them as on, and a file appears after the backup hour.
- A downloaded backup opens with Backup → Restore → Check backup (no need to restore).
- `HEALTH_DATA_KEY`, `BACKUP_KEY` and your backup passphrase are stored outside the server.
