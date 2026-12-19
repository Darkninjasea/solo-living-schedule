# Security

SOLO LIVING SCHEDULE will hold finances, sleep and health information, so the foundation treats
security as a core feature. Everything below is implemented and covered by tests unless marked
otherwise.

## Accounts

- **Single owner.** `POST /auth/setup` creates the owner once. Registration then closes permanently,
  enforced in the service (409) and by a unique index on `users.is_owner` that rejects a second owner
  even when requests race (tested with three concurrent setups).
- **Setup token.** If `SETUP_TOKEN` is set, setup also requires it, so nobody can claim a fresh
  internet-facing install before you do. Recommended for every production deployment.
- **Password hashing:** Argon2id with m=64 MiB, t=3, p=1. Older or weaker hashes are re-hashed
  transparently at the next sign-in. Unknown-email sign-ins still run a full hash verification, so
  timing doesn't reveal whether an account exists.
- **Password policy** follows NIST SP 800-63B: 12–128 characters, not only spaces, not trivially
  repetitive, not the email address. No composition rules and no silent truncation.
- **Lockout:** 5 consecutive failures (configurable) lock the account for 15 minutes. This
  deliberately tells the owner the account is locked (`423`), which also reveals that the email is the
  owner's. For a single-owner app, a clear message for the owner was judged more important.
- **Password reset** has no email flow. `npm run owner:reset-password` runs on the server, reads the
  password without echoing it, unlocks the account, signs out every session and writes an audit entry.
  Shell access to the server is the trust boundary.

## Sessions

- Opaque 256-bit random tokens in an HttpOnly, `SameSite=Strict`, `Path=/` cookie. In production the
  cookie is `Secure` with the `__Host-` prefix.
- The database stores only the SHA-256 of the token, so a database leak does not expose live sessions.
- Absolute lifetime (`SESSION_MAX_AGE_HOURS`, default 30 days) and idle timeout
  (`SESSION_IDLE_TIMEOUT_HOURS`, default 7 days). Expired sessions are rejected and deleted, and an
  hourly job purges leftovers.
- Signing in replaces any existing session on that browser (no session fixation). Changing the
  password signs out all other sessions. The owner can sign out individual devices.

## CSRF

Signed double-submit tokens (OWASP): `random.HMAC(secret, sessionHash + random)`. A state-changing
request must carry the token in both the cookie and the `X-CSRF-Token` header, and the signature must
match the **current** session. That includes login and setup. Combined with `SameSite=Strict`
cookies and no permissive CORS, cross-site requests cannot act as the owner.

## Transport and headers

- Helmet with a strict Content Security Policy: `default-src 'self'`, no inline scripts,
  `frame-ancestors 'none'`, `object-src 'none'`. HSTS and `upgrade-insecure-requests` are on whenever
  cookies are secure (HTTPS).
- `X-Powered-By` is removed. API responses are `Cache-Control: no-store`.
- CORS is off by default. Allow extra origins explicitly with `CORS_ORIGINS`.
- Behind a reverse proxy, set `TRUST_PROXY` so rate limits and audit IPs use the real client address.

## Input, output and errors

- Every request body, query and parameter is validated with Zod. Unknown profile fields are rejected.
- Prisma uses parameterised queries only, which prevents SQL injection. React escapes all output,
  and there is no `dangerouslySetInnerHTML`.
- JSON bodies are capped at 100 KB.
- Errors return stable codes and plain messages, never stack traces. Logs redact cookies, CSRF
  headers, and password and token fields.

## Rate limiting

- All API routes: 300 requests per minute per IP (configurable).
- Setup, login and password change: 20 requests per 15 minutes per IP (configurable).
- The limiter is in memory, which suits a single server process. Several instances would need a
  shared store (Redis).

## Audit log

Setup, sign-ins (success and failure with reason), lockouts, sign-outs, password changes and resets,
device sign-outs and settings changes are recorded with time, IP and user agent. Metadata is
restricted to non-sensitive context. Tests check that attempted passwords never reach the log.

## Configuration safety

Startup fails with a clear list of problems if the configuration is invalid. In production it also
refuses placeholder `SESSION_SECRET` values and `COOKIE_SECURE=false`. `.env` is git-ignored; only
`.env.example` is committed.

## Health and sleep data

- **Encryption at rest.** Sleep notes and everything written in health records, Health Checker
  results and conversations are encrypted with AES-256-GCM (random IV per value, authenticated) using
  `HEALTH_DATA_KEY`. The server refuses to start in production without a valid 32-byte key. Outside
  production a key is derived from `SESSION_SECRET` so development works without one.
- **Consent.** Nothing is sent to an AI provider until the owner turns AI checks on; the choice and
  its time are stored, and turning it off takes effect on the next check.
- **Minimal prompts.** The provider receives only what was typed into that check and, if ticked and
  confirmed current, the names of active conditions, allergies and active medications. No name,
  email, account id, notes, doses, readings history or other records.
- **Keys stay on the server.** `ANTHROPIC_API_KEY` is read only by the server; no AI key exists in
  the web bundle. In the Claude edition the AI is Claude itself through the artifact's `sample`
  capability, which asks the person for permission on first use.
- **Safety before AI.** Emergency signs stop the check before any provider is contacted. AI output
  is schema-validated and filtered; the AI cannot lower the level of care.
- **No caching, no leaking.** Health responses are `no-store`; health reminders don't name the
  appointment; the AI checker has its own rate limit (20 per 10 minutes).
- **Deletion.** Any record, any conversation, any sleep import, or all health data at once.

## AI features (Phase 6)

- Off until the owner turns them on in Settings; the choice is dated and audited. Health and sleep
  data are included only with the separate Health consent.
- The server keeps the provider key in its environment. The browser never sees it.
- The assistant reads records only through owner-scoped tools that return small summaries, and can
  only _propose_ tasks, one-time events and shopping items. Each proposal is validated with the
  same schemas as the owner's own input and runs only when the owner confirms it. There are no tools
  for payments, transactions, deletions or health records.
- AI answers are parsed leniently, then checked with the normal input rules before anything can be
  saved; recipe ideas and photo estimates are labelled as estimates and saved only on request.
- AI report summaries lose any sentence quoting a number that the calculated report doesn't contain.
- Assistant messages, titles and proposals, saved reports and photo estimates are sealed at rest
  with `HEALTH_DATA_KEY`. Food photos are not stored.
- AI endpoints share the `ai` rate limit and send `Cache-Control: no-store`.

## Shared partner workspace

- **One owner, one partner, separate accounts.** Public registration stays closed; the only way in
  for a second person is an invitation the owner creates. The link carries 32 random bytes; the
  server keeps only their SHA-256, the link works once (claimed atomically) and expires after
  7 days, and a new invitation cancels the pending one. Previews and acceptance share the auth rate
  limit. The partner chooses her own Argon2id-hashed password; the owner never knows it.
- **Server-side, default-deny.** Every request resolves the person's role and the partner's
  permissions from the database. Anything outside the shared areas answers `403` for a partner,
  whatever the URL; inside them each action checks its permission, judged by what the request
  really changes. Records always stay the owner's (`user_id`); the partner is recorded as the actor
  (`created_by_id`, `updated_by_id`, `completed_by_id`, audit `user_id`).
- **Locked.** Account security, deleting the owner's account and system-wide settings are never
  grantable. A partner's Settings show only her own profile, password, devices and notification
  preferences.
- **Never shared.** Health records, sleep logs, the Health Checker, AI conversations, reports,
  budgets, bills and savings. Finance transactions only with "Manage financial transactions",
  off by default.
- **Deletes are confirmed.** A partner's deletes need `?confirm=true` on the API as well as the
  dialog; she can delete only the tasks she added.
- **Immediate revocation.** Removing access ends all her sessions in the same transaction, closes
  her live connection, and makes her next request (and sign-in) fail. Her past additions stay,
  with her name.
- **Live updates leak nothing.** The event stream sends only a topic and the actor's id to the
  two members of the workspace; screens refetch through the normal permission checks.
- **Activity history.** The owner sees every shared action with who did it. Metadata holds titles
  and field names only: never passwords, tokens, message text or money amounts.
- **No AI for the partner.** Her planner is rule-based: it proposes, shows overlaps, and changes
  nothing until she confirms, through the same checked API. The owner's AI assistant stays his.

## Backups (Phase 8)

- Backup files are encrypted with AES-256-GCM over gzip. Downloaded backups use a passphrase of
  at least 12 characters (scrypt); automatic ones use the server's `BACKUP_KEY`.
- Health and sleep records go into a backup only with the owner's explicit consent, and stay
  encrypted with `HEALTH_DATA_KEY` inside it.
- Export, restore and delete-all are owner only, need the account password, and use the
  sign-in rate limiter. Restore and delete-all also need a typed confirmation.
- A restore is checked first (integrity, database structure, real column names, health key),
  then runs in one transaction with every link checked, and signs everyone out.
- See [BACKUP.md](BACKUP.md).

## Windows app (Phase 7)

Context isolation, sandbox, no Node.js in the page, a small checked bridge, navigation,
request and permission lockdown, a fallback CSP and Electron fuses. See [DESKTOP.md](DESKTOP.md).

## Offline (Phase 7)

The service worker caches only the app's own files, never `/api/`. Data kept on the device for
offline use is cleared on sign-out and when the session expires. Changes made offline carry an
`Idempotency-Key`, stored per user for 7 days, so a repeated send is applied once.

## V2: two accounts, shared spaces (Phases 1–6)

- **Workspace isolation.** Each person owns their records; a partner reaches the owner's only
  with the `x-sls-space: workspace` header _and_ an active partnership, and then only within the
  permissions the server loads for every request. An account with no partnership asking for a
  workspace gets its own records. `tests/integration/security-v2.test.ts` probes every V2 record
  type with another account's ids (404 or 409, never data) and checks that private schedules,
  tasks and transactions stay invisible to the partner by list, by id and in totals and exports.
- **Private by default where it matters.** Transactions start private; schedules and tasks can
  be private; wellness (exercise, check-ins, journals) is never reachable from someone else's
  workspace. Journals are sealed with `HEALTH_DATA_KEY` like health records, and wellness tables
  are left out of backups unless health records are included.
- **Pair ledgers.** Shared expenses and challenges belong to the pair, not a space: both people
  see them, a partner writes only with "Shared expenses" or "Shared challenges", and a share goes
  into someone's own books only when they add it themselves.
- **Notifications respect each person's choices**, including challenge notices (which didn't
  before Phase 4), and a private record never notifies the other person.
- **The AI assistant reads only its owner's records.** In the owner's workspace the partner has
  the rule-based command box instead. Every assistant change, including the new moves and meal
  plans, is a proposal confirmed in the app; health and wellness data reach the AI only with the
  separate consent.
- **Errors.** Database conflicts answer 409 or 503 with a plain message; nothing internal is sent.
  The web app shows a message on the failing page instead of a blank screen, and reloads once
  when a deploy replaced its code files.

## Review and remaining work

The Phase 8 review, its fixes and the remaining risks are in
[SECURITY_REVIEW.md](SECURITY_REVIEW.md). Not yet implemented: rotation of `HEALTH_DATA_KEY`.
