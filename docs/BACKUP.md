# Backup, restore and recovery

Everything here is on the **Backup** page (owner only) and in the API under
`/api/v1/backup` (see [API.md](API.md)). The Claude edition stores its data in Claude's own
storage, so it has no backup page; its Finance and Health pages still export CSV files.

## Kinds of backup

| Kind                    | When                                                          | What it holds                                                                 | Locked with                              |
| ----------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------- |
| Downloaded backup       | Whenever you choose Download a backup                         | Everything; health and sleep records only if you tick the option and confirm  | Your passphrase (at least 12 characters) |
| Daily automatic backup  | Once a day after `BACKUP_HOUR` (default 02:00, app time zone) | Everything except health and sleep records                                    | The server's `BACKUP_KEY`                |
| Weekly automatic backup | On `BACKUP_WEEKLY_DAY` (default Sunday)                       | Everything; health and sleep records only if you turned that on and confirmed | The server's `BACKUP_KEY`                |
| Spreadsheets            | Finance and Health pages, Export CSV                          | Transactions, or health and sleep logs, as CSV                                | Not encrypted: keep the files private    |

Automatic backups need `BACKUP_KEY` in production. Without it, the Backup page says they are
off; downloaded backups still work. In development a key is derived from `SESSION_SECRET` and
the page says so.

Never included in any backup: sign-in sessions, the migration history, saved change keys
from offline use, and the backup settings and list themselves.

### Health and sleep records

They are sensitive, so they are left out unless you say otherwise. Since V2 Phase 4 the wellness
records (exercise, daily check-ins and their journals, wellness goals) count as health records
here and follow the same choices:

- For a downloaded backup, tick "Include health and sleep records" and the confirmation below
  it. The confirmation is required each time.
- For weekly backups, turn on "Include health and sleep records in weekly backups" and
  confirm. The date you agreed is stored, and you can turn it off at any time.
- Health and sleep notes are already encrypted in the database with `HEALTH_DATA_KEY`. In a
  backup they stay encrypted with that key, inside the backup's own encryption.

## Keeping and checking

- The server keeps the newest `BACKUP_KEEP_DAILY` daily backups (default 7) and
  `BACKUP_KEEP_WEEKLY` weekly backups (default 5), and deletes older files.
- Each automatic backup is read back and decrypted right after it is written. If that fails,
  it is marked as failed and shown on the Backup page; failed entries are cleared after a week.
- Check again re-reads a stored backup and checks its integrity at any time.
- Files are written with owner-only permissions (folder `0700`, files `0600`).
- Automatic backups live on the same machine as the database. **Download a backup to another
  place regularly** (once a week is a good habit), so losing the machine doesn't lose your data.

## Restoring

Restoring replaces the data in the app with the data in the backup. It can't be undone, so
download a fresh backup first if there is anything you may want back.

1. Backup → Restore from a backup. Choose a downloaded file, or Restore next to an automatic
   backup.
2. For a downloaded file, enter its passphrase. Enter your account password.
3. Choose **Check backup**. Nothing changes yet: you see when the backup was made, whether it
   holds health and sleep records, and how many records of each kind are in the app now
   compared with the backup.
4. Type `REPLACE` and choose **Restore backup**.
5. Everyone is signed out. Sign in again with the password from the restored data.

What happens on the server:

- The backup is decrypted and its integrity checked (any change to the file is detected).
- The restore is refused if the backup was made with a different database structure (another
  app version: restore it with the version that made it, then update), or if its health
  and sleep notes were encrypted with a different `HEALTH_DATA_KEY`.
- All tables in the backup are replaced in one database transaction. Every link between
  records is checked before saving; if any is broken, nothing changes.
- A backup without health and sleep records leaves the current health and sleep records as
  they are. The check step tells you when this applies.
- While a restore runs, other requests get a short "try again" reply.
- The restore is recorded in the audit log.

## Deleting all data

Backup → Delete all data removes every record, including the owner account, and returns the
app to first-run setup. It needs your password and the words `DELETE EVERYTHING`. You can
also delete the automatic backups stored on the server. Download a backup first if you may
want the data later.

## Recovery: if the server is lost

You need: a backup file (a downloaded one with its passphrase, or a copy of an automatic one
with the old `BACKUP_KEY`), and the old `HEALTH_DATA_KEY` if the backup holds health and
sleep notes.

1. Install the same app version on a new server ([DEPLOYMENT.md](DEPLOYMENT.md)). Set
   `HEALTH_DATA_KEY` to the old value. For an automatic backup file, also set `BACKUP_KEY`
   to the old value.
2. Start it and create a temporary owner account with the setup token.
3. Backup → Restore from a backup → choose the file → Check backup → `REPLACE` → Restore.
4. Sign in with your old account. The temporary account no longer exists.
5. If you have since updated the app, update the new server now; migrations run on start.

If `HEALTH_DATA_KEY` is lost, the encrypted health and sleep notes in any backup can't be read.
Restore a backup without health and sleep records instead (any daily backup, or a download
without them); everything else comes back.

If you forget the owner password, reset it from the server's terminal:

```bash
docker compose -f docker-compose.prod.yml exec app node server/dist/reset-owner-password.js
# or, without Docker:
npm run owner:reset-password
```

## File format

A `.slsbackup` file is:

```
SLSBACKUP1\n
{"format":1,"app":"SOLO LIVING SCHEDULE","createdAt":…,"origin":…,"includesSensitive":…,"schema":…,"key":{…}}\n
<12-byte IV><AES-256-GCM ciphertext of gzip(JSON)><16-byte tag>
```

- The header line is readable without the key (so the app can show what a file is before
  asking for the passphrase) and holds nothing personal. It is authenticated as GCM
  additional data, so changing it makes the file fail to open.
- Passphrase backups derive the key with scrypt (N = 2^17, r = 8, p = 1, 16-byte random salt).
  Server backups use `BACKUP_KEY` directly.
- The JSON holds a manifest (rows per table and a SHA-256 of the table data) and every table's
  columns and rows. Decimals, dates and large integers are kept as exact strings; binary
  values are marked and base64-encoded.
- `schema` is a SHA-256 fingerprint of the tables and columns, compared before restoring.

The format is tested in `tests/integration/backup.test.ts`: wrong passphrases, changed bytes,
a forged header, a different database structure, a different health key, the full round trip,
the automatic schedule with retention, and deleting all data.
