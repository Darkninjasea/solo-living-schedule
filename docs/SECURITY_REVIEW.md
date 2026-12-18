# Security review (Phase 8)

Done in session 10, on 16 December 2026, over the whole repository: server, web app, desktop
app, backups, offline support and deployment files. [SECURITY.md](SECURITY.md) describes the
design; this document records what was checked, what was fixed, and what risk remains.

## Dependencies

`npm audit` was run on the whole workspace.

| Finding                                                                      | Where it runs                         | Action                                                         |
| ---------------------------------------------------------------------------- | ------------------------------------- | -------------------------------------------------------------- |
| `effect` (through Prisma's config loader)                                    | Server, production                    | Fixed with an `overrides` entry pinning `effect` to `^3.22.6`. |
| Electron ≤ 42.11.15 (several advisories)                                     | Windows app                           | Upgraded to Electron 45.7.0. The desktop tests pass on it.     |
| `tar`, `glob`, `minimatch`, `semver`, `temp`, `rimraf` (13 moderate, 1 high) | electron-builder and electron-updater | Accepted for now, see below.                                   |

After the fixes, `npm audit --omit=dev` (everything the server ships with) reports **0
vulnerabilities**.

The 14 remaining findings are all in the Windows build tools. They run on the developer's or
CI's machine when the installer is built, and only read files from this repository. npm's
suggested fix is to move to older electron-builder and electron-updater releases, which would
undo other fixes, so the tools stay on their current versions until new releases drop these
dependencies. One of them, `semver` inside electron-updater, ships in the app: it parses version
numbers from the update feed. The app checks no feed unless one is configured at build time, and
a feed should only ever be your own HTTPS address.

## Code checks

Searched the server, web app, desktop app and shared packages for:

| Pattern                                  | Result                                                                                                                                                      |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dangerouslySetInnerHTML`, `innerHTML =` | None. React escapes all text.                                                                                                                               |
| `eval`, `new Function`                   | None.                                                                                                                                                       |
| `$queryRawUnsafe`, `$executeRawUnsafe`   | None in the app (tests only). Raw queries use Prisma's tagged templates, which bind values.                                                                 |
| `child_process`, `shell: true`           | None.                                                                                                                                                       |
| SQL built from strings                   | Only in the backup service, for table names. Table names come from the database's own list, and a restore is refused unless every table in the file exists. |

### Fixed during the review

- **Backup column names.** A restore wrote the column names listed inside the backup file into
  the SQL as identifiers. A file can only be opened with its passphrase and only the owner can
  restore, after re-entering the password and typing `REPLACE`, but a hand-made file with the
  right fingerprint could have listed a column name containing SQL. The check step now also
  requires each table in the file to list exactly the table's real columns, and every row to
  have one value per column; otherwise the backup is treated as a different database
  structure and refused. Test: "refuses a backup made for another database structure…" in
  `tests/integration/backup.test.ts`.
- **Container settings.** Copying the development `.env.example` into a production container
  would have set `HOST=127.0.0.1` (unreachable behind the proxy) and `COOKIE_SECURE=false`
  (refused in production). `docker-compose.prod.yml` now sets the address, port, secure cookies,
  proxy trust, web app and backup folder itself, and `.env.production.example` holds only the
  production settings.
- **Ignored files.** `.gitignore` now covers `*.slsbackup` (the backup extension), so a backup
  saved in the project folder is never committed or zipped.

## Checklist

| Area              | Check                                                                                                                                                                       | Status                     |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| Accounts          | Passwords hashed with Argon2id; lockout after repeated failures; sign-up closes after the owner exists; optional setup token                                                | Done (Phase 1), re-checked |
| Sessions          | HttpOnly, SameSite=Strict, Secure in production; idle and absolute timeouts; all sessions end on password change and on restore                                             | Done                       |
| CSRF              | Double-submit token on every change; the `Idempotency-Key` header is allowed by CORS but doesn't replace the token                                                          | Done                       |
| Headers           | CSP, HSTS, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `nosniff`, checked on the production build                                                              | Done                       |
| Input             | Every body and query validated with Zod; errors never echo internals                                                                                                        | Done                       |
| Rate limits       | Global and sign-in limits; backup export, restore and erase use the sign-in limiter                                                                                         | Done                       |
| Health data       | Notes encrypted at rest with `HEALTH_DATA_KEY`; consent for imports, AI and backups                                                                                         | Done                       |
| AI keys           | Server only, never in the web or desktop app                                                                                                                                | Done                       |
| Partner workspace | Server-side permission checks on every shared route; private data never shared                                                                                              | Done                       |
| Backups           | AES-256-GCM, scrypt for passphrases, authenticated header, integrity check, owner and password required, typed confirmation, transaction with link check, audit log         | Done (Phase 8)             |
| Delete all data   | Owner only, password and typed confirmation; the audit log is erased with everything else                                                                                   | Done (Phase 8)             |
| Offline           | The service worker never caches `/api/`; saved data cleared on sign-out and on an expired session; replayed changes are applied once per key and keys are bound to the user | Done (Phase 7)             |
| Electron          | Context isolation, sandbox, no Node in the page, small checked bridge, navigation and request lockdown, permission lockdown, fallback CSP, fuses                            | Done (Phase 7)             |
| Deployment        | Secrets only in `.env` (never in the zip or image); the image runs as a non-root user; HTTPS by Caddy; production refuses insecure cookies and a missing health key         | Done (Phase 8)             |

## Remaining risks

- **One server process.** The rate limiter and the live-update hub keep their state in
  memory. Running two copies of the server behind a load balancer would weaken the limits.
  This app is designed for one process.
- **Local desktop pages.** The first-run and offline screens are local files with their own
  bridge. They are checked by origin (`file:`) and carry their own strict CSP; any other
  `file:` page is refused navigation.
- **Unsigned Windows builds.** Until the installer is signed, Windows can't verify who made
  it. Download it only from where you built it.
- **NSIS installer not verified here.** Wine crashed in the development sandbox, so only the
  portable zip was built and inspected there. The CI workflow builds the installer on Windows.
- **No `HEALTH_DATA_KEY` rotation.** Changing the key would make existing notes unreadable.
  Rotation would need a re-encryption step; it is on the roadmap.
- **Backups on the same machine.** Automatic backups protect against mistakes, not against
  losing the server. The Backup page and [BACKUP.md](BACKUP.md) ask the owner to download
  copies elsewhere.
- **Free hosting.** The recommended free host can stop a machine it considers idle. Data is
  kept, but the app is down until restarted. See [DEPLOYMENT.md](DEPLOYMENT.md).
