# Database

- **Engine:** MySQL 8 (tested on 8.0.46), InnoDB, `utf8mb4` / `utf8mb4_unicode_ci`
- **Database:** `solo_living_schedule`
- **Schema (single source of truth):** [`database/schema.prisma`](../database/schema.prisma)
- **Migrations:** [`database/migrations/`](../database/migrations), applied in name order
- **ORM:** Prisma 7 with `@prisma/adapter-mariadb` (the MariaDB connector supports MySQL 8)

## Conventions

| Rule                                                                              | Why                                                                            |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Table and column names are `snake_case`; Prisma models are `PascalCase`           | Matches the specification's table names                                        |
| Primary keys are UUIDv7 `CHAR(36)`                                                | Time-ordered for InnoDB, and safe to create offline for the Phase 7 sync queue |
| Timestamps are `DATETIME(3)` in **UTC**                                           | Displayed in Asia/Manila by the clients                                        |
| Money is `DECIMAL(15,2)` (Phase 3 onward)                                         | No floating-point money, ever                                                  |
| Every user-owned table has `user_id` with a foreign key and an index              | Owner scoping and fast lookups                                                 |
| Historical values are snapshotted where they can change later (nutrition, prices) | History must not be rewritten                                                  |

## Phase 1 tables

| Table           | Purpose                                                                                                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `users`         | The owner account. `is_owner` is `TRUE` for the owner and has a unique index, so the database itself rejects a second owner. Also stores the Argon2id hash, failed-attempt counter and lock time |
| `user_settings` | One row per user: time zone, currency, locale, dashboard layout (JSON; `NULL` means the default layout)                                                                                          |
| `sessions`      | Server-side sessions. Stores only the SHA-256 of the session token, plus absolute expiry and last-seen time for the idle timeout                                                                 |
| `audit_logs`    | Security events. `user_id` is set to `NULL` if the user is deleted, so the history survives                                                                                                      |

Cascades: deleting a user deletes their settings and sessions. Audit rows keep the event with
`user_id = NULL`.

## Phase 2 tables

| Table                 | Purpose                                                                                                                                                                                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `task_categories`     | The nine built-in categories per owner (`slug` unique per owner), shared by schedules and tasks                                                                                                                                                                          |
| `schedules`           | Events and routines. A repeating series is **one row** with its rule (`recurrence_frequency`, `recurrence_interval`, `recurrence_weekdays` bit mask Sunday = 1 … Saturday = 64, inclusive `recurrence_until` date, `recurrence_count`); occurrences are expanded on read |
| `schedule_exceptions` | One moved or cancelled occurrence of a series, keyed by `(schedule_id, original_start)`                                                                                                                                                                                  |
| `routine_steps`       | Ordered checklist steps of a routine                                                                                                                                                                                                                                     |
| `routine_step_logs`   | A step checked off for one local date; unique per `(step_id, occurrence_date)`, so checking twice changes nothing                                                                                                                                                        |
| `tasks`               | One-off to-dos. `due_at` holds the due instant; date-only tasks store the start of that Manila day with `due_has_time = FALSE`                                                                                                                                           |
| `notifications`       | In-app notifications. `dedupe_key` is unique per owner, which is what makes the reminders job safe to retry                                                                                                                                                              |
| `scheduled_jobs`      | Background job state: a lease lock (`locked_until`, `locked_by`), the cursor of the last successful run, and failure tracking. Phase 6's automation engine builds on it                                                                                                  |

`user_settings` gained `week_starts_on` (0 = Sunday, 1 = Monday, default 1).

**Duplicate recurring events.** `recurrence_signature` is the SHA-256 of the series' normalised
title, kind, local times, duration and rule. The unique key `(user_id, recurrence_signature,
start_at)` stops an identical series being inserted twice even under concurrent requests; the
service also refuses an identical series whose date range overlaps an existing one.

Cascades: deleting a schedule deletes its exceptions, steps and step logs; deleting a category sets
`category_id` to `NULL` on schedules and tasks; deleting the user deletes everything above.

## Phase 3 tables (finance)

All money columns are `DECIMAL(15,2)`; the code converts them to integer centavos and never uses
floating point.

| Table               | Purpose                                                                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `payment_methods`   | Cash, GCash, Maya, Bank Transfer, Debit/Credit Card, Other, per owner (`slug` unique per owner)                                                                                             |
| `transactions`      | Income and expenses. `amount` is positive, `type` gives the direction, `occurred_on` is the local date. `source = BILL_PAYMENT` rows belong to a bill payment                               |
| `budgets`           | One plan per owner and month (`month` CHAR(7), unique per owner): planned income (NULL = use recorded), planned savings, alert levels (JSON)                                                |
| `budget_categories` | Per-category limit or reserved essential amount, unique per budget and category                                                                                                             |
| `bills`             | Recurring or one-time bills: amount, frequency, first due date, optional end date, reminder days, default payment method, `active`                                                          |
| `bill_payments`     | One payment of one due date, with its own amount (history survives amount changes). Unique `(bill_id, due_date)` prevents double payment; unique `transaction_id` links exactly one expense |
| `savings_goals`     | Goals with optional target and date, emergency-fund flag, `archived_at`                                                                                                                     |
| `savings_entries`   | The savings ledger: contributions and withdrawals. Balances are never stored, always summed; a withdrawal locks the goal row (`SELECT … FOR UPDATE`) so the balance can't go negative       |

`notifications.type` gained `BUDGET_ALERT`, `BILL_REMINDER`, `BILL_OVERDUE`, `SAVINGS_MILESTONE`.
The services refuse to delete a bill with payments, a payment's expense directly, or a goal with
entries (archive instead); the cascades only act when the whole account is deleted.

## Phase 4 tables (independent living)

Quantities are `DECIMAL(10,3)` (ingredient amounts, servings, stock) or `DECIMAL(13,3)` (goal
amounts), computed in thousandths. Nutrition is stored as integers: kcal, and grams × 10
(`protein_tenths` …). Prices are `DECIMAL(15,2)`.

| Table                | Purpose                                                                                                                                                                                      |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `recipes`            | Recipes with servings, times, difficulty, category, equipment (JSON), safety notes, favorite, and optional nutrition per serving with its source (`LABEL` or `ESTIMATE`)                     |
| `recipe_ingredients` | Ordered ingredients: quantity (NULL = to taste), unit, note, estimated cost                                                                                                                  |
| `recipe_steps`       | Ordered steps with an optional timer                                                                                                                                                         |
| `foods`              | The owner's food list: state (`RAW`, `COOKED`, `PACKAGED`), serving label, nutrition per serving, source                                                                                     |
| `nutrition_targets`  | One row per owner; NULL = no target                                                                                                                                                          |
| `food_logs`          | What was eaten, as a **snapshot**: name, state and totals are copied at log time; `source_id` is a plain reference with no foreign key, so editing or deleting a food never rewrites history |
| `water_logs`         | Water per day, in ml                                                                                                                                                                         |
| `meal_plans`         | Planned meals: date, meal slot, recipe (set NULL if deleted; the title is kept), servings, status `PLANNED`/`EATEN`/`SKIPPED`, and the unique `food_log_id` made when confirmed as eaten     |
| `shopping_lists`     | Lists; `completed_at` is set once when the purchase is confirmed, and unique `transaction_id` links the one Finance expense (set NULL if that expense is deleted)                            |
| `shopping_items`     | Items with quantity, unit, estimated and actual price, purchased flag, and where they go in inventory                                                                                        |
| `inventory_items`    | Stock by location (`PANTRY`, `FRIDGE`, `FREEZER`, `HOUSEHOLD`), with optional low-stock level and expiry date                                                                                |
| `inventory_usage`    | Every change to stock, signed, with its reason (`USED`, `COOKED`, `DISCARDED`, `ADDED`, `PURCHASED`, `ADJUSTED`)                                                                             |
| `chores`             | Household chores with a schedule (`ONCE`, `DAILY`, `WEEKLY` with a weekday bit mask, `MONTHLY` with a day of month), optional reminder time and `active`                                     |
| `chore_completions`  | One due date done; unique `(chore_id, due_date)`                                                                                                                                             |
| `habits`             | Habits: area, `DAILY` (with planned rest weekdays) or `WEEKLY` (times per week), start date, an optional routine (`schedules`, set NULL if deleted), archived                                |
| `habit_checkins`     | One day of a habit, `DONE` or `REST`; unique `(habit_id, date)`                                                                                                                              |
| `goals`              | Goals: unit, target, period (`TOTAL`, `DAILY`, `WEEKLY`), start, deadline, optional linked habit (set NULL if deleted), archived                                                             |
| `goal_entries`       | Progress entries                                                                                                                                                                             |

`notifications.type` gained `INVENTORY_ALERT` and `CHORE_REMINDER`. Migrations:
`20261215010000_recipes`, `20261215020000_nutrition`, `20261215030000_meal_plans`,
`20261215040000_groceries`, `20261215050000_household`, `20261215060000_habits_goals`.

## Phase 5 tables (sleep and health)

| Table                                                         | Holds                                                                                                                                                                     |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sleep_logs`                                                  | One night per user and wake-up date (unique); typed times and the computed instants and minutes; `notes_sealed`; `source` USER or IMPORT; stage minutes only from imports |
| `sleep_factors`                                               | One row per night: caffeine, exercise, stress, screens, late meal, room (JSON), alcohol                                                                                   |
| `sleep_goals`                                                 | One per user: preferred times, duration, wind-down and wake-up routines (`ON DELETE SET NULL`)                                                                            |
| `sleep_reminders`                                             | Kind, time, weekday mask, enabled                                                                                                                                         |
| `sleep_import_logs`                                           | Source, file name, counts; deleting one cascades to its nights                                                                                                            |
| `sleep_device_connections`                                    | Foundation only; nothing writes to it until a device integration exists                                                                                                   |
| `health_profiles`                                             | One per user: history, wellness goals, notes (sealed)                                                                                                                     |
| `health_conditions`, `health_allergies`, `health_medications` | `data_sealed` and `source`                                                                                                                                                |
| `health_readings`                                             | `type` and `taken_at` in the clear; values and notes sealed                                                                                                               |
| `health_symptoms`                                             | `started_on`, `ended_on` in the clear; the rest sealed                                                                                                                    |
| `health_appointments`                                         | `at` and `remind_minutes_before` in the clear; the rest sealed                                                                                                            |
| `health_ai_conversations`, `health_ai_messages`               | Sealed title and messages; messages cascade with the conversation                                                                                                         |
| `health_assessments`                                          | Each Health Checker result, sealed, with its time                                                                                                                         |
| `health_consents`                                             | One per user and kind (`AI_PROCESSING`), with when it was decided                                                                                                         |

**Sealed** columns hold `v1.<iv>.<tag>.<ciphertext>` (AES-256-GCM, base64url) made with
`HEALTH_DATA_KEY`. A database dump without that key reveals when records were made and what kinds
of readings exist, not their content. Keep the key out of the database backups and back it up
separately: without it the data can't be read.

## Phase 6 tables (intelligence)

Migration `20261215120000_intelligence`.

| Table                 | Purpose                                                                                                                                                   |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `automation_rules`    | One row per owner and automation kind the owner changed: on/off, local time (`HH:mm`), weekdays (JSON). Kinds without a row use their defaults            |
| `automation_logs`     | One row per run, unique per owner and `run_key` (`kind:date`, or `kind:manual:<ms>`): status, attempts, late, manual, times, message, error. Kept 60 days |
| `weekly_reports`      | A saved weekly report per week start (`data_sealed`) and its optional AI summary (`ai_sealed`)                                                            |
| `ai_conversations`    | Assistant conversations; the title is sealed                                                                                                              |
| `ai_messages`         | Messages (sealed content), the tools used (`looked_at`, plain labels), proposed actions (sealed JSON)                                                     |
| `food_photo_analyses` | A photo estimate (sealed items and notes), its status (`PENDING`, `CONFIRMED`, `DISCARDED`) and the food-log ids it created. The photo is never stored    |

Also: `user_settings.ai_enabled` and `ai_decided_at`, and the notification type `AUTOMATION`.

## Shared partner tables

Migrations `20261215130000_partner_accounts` and `20261216090000_partner_collaboration`. Nothing
existing was duplicated: the owner's records keep `user_id`, and the partner works on them through
the workspace.

| Table (spec name)                                        | Purpose                                                                                                                                                                                                                     |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared_workspaces` (shared_workspaces)                  | One per owner (`owner_id` unique), created the first time it is needed                                                                                                                                                      |
| `workspace_members` (user_relationships)                 | The partner's membership: role, status `ACTIVE`/`REVOKED`, joined and revoked times. `active_slot` is `TRUE` while active and `NULL` once revoked; the unique index `(workspace_id, active_slot)` allows one active partner |
| `partner_invitations` (partner_invitations)              | Email, optional name, SHA-256 of the token (never the token), expiry (7 days), accepted/revoked times                                                                                                                       |
| `role_permissions` (role_permissions)                    | The partner's permissions in a workspace (`permission`, `allowed`); keys without a row use their defaults; locked keys are never stored as allowed                                                                          |
| `schedule_occurrence_states`                             | The status of one occurrence of a recurring series (`PENDING`, `COMPLETED`, `POSTPONED`, `CANCELLED`) and who set it                                                                                                        |
| `assistant_notes` (assistant_notes)                      | Messages, suggestions, reminders, instructions and journal entries; important, pinned, status (`OPEN`, `DONE`, `ACCEPTED`, `DECLINED`), who resolved it, optional schedule or task                                          |
| `shared_messages`, `message_reactions` (shared_messages) | Discussions by `thread_type` (`GENERAL`, `SCHEDULE`, `TASK`, `NOTE`) and `thread_id`; one reaction per person and emoji                                                                                                     |

Columns added to existing tables:

- `schedules`: `status`, `priority`, `created_by_id`, `updated_by_id`, `assignee_id`
- `tasks`: `created_by_id`, `updated_by_id`, `assignee_id`, `completed_by_id`
- `notifications`: `actor_id`, and the types `SCHEDULE_CHANGE`, `TASK_UPDATE`, `NOTE_POSTED`,
  `MESSAGE_RECEIVED`, `DEADLINE_SOON`
- `user_settings`: `notification_preferences` (JSON; the spec's `user_preferences`)

The spec's `schedule_participants` and `task_assignments` are the `assignee_id` columns (one
optional assignee: the owner or the partner), and `reminders` are the existing `reminder_minutes`
and `remind_at` fields. The spec's `activity_logs` is the existing `audit_logs`, which records the
acting person in `user_id` and the shared actions listed in [API.md](API.md#activity-history).
Existing schedules and tasks were backfilled as created and edited by their owner.

### Rolling back the partner system

[`database/rollback/partner_system.sql`](../database/rollback/partner_system.sql) undoes both
migrations, newest first, and removes them from Prisma's history. It deletes the partner's account
and everything only the partner system uses (invitations, permissions, notes, messages,
reactions, collaboration notifications, statuses and priorities); the owner's schedules, tasks and
other records stay. Take a backup, deploy the application version from before the partner system,
then run:

```bash
mysql -u <user> -p <database> < database/rollback/partner_system.sql
npm run db:status   # the two partner migrations show as not applied
```

It was checked by applying every migration to a scratch database with an owner and a partner in
it, running the script, and comparing `mysqldump --no-data` with a database built from the
migrations before the partner system: identical.

## Phase 7 and 8 tables

| Migration                    | Table              | Purpose                                                                                                                                                                                                                                    |
| ---------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `20261217090000_backups`     | `backup_settings`  | One row: automatic backups on or off, whether weekly backups include health and sleep records, and when the owner agreed to that                                                                                                           |
| `20261217090000_backups`     | `backup_records`   | One row per automatic backup: kind (`DAILY`, `WEEKLY`), local date (unique per kind), file name, size, row count, whether it includes health and sleep records, status (`VERIFIED`, `FAILED`, `DELETED`), error, created and checked times |
| `20261217100000_idempotency` | `idempotency_keys` | Changes sent with an `Idempotency-Key` (offline sync): user, key (unique per user), method, path, SHA-256 of the body, and the stored response. A row with no status is still running. Kept 7 days, removed by the session cleanup job     |

These three tables are never copied into backups, and neither are `sessions` and
`_prisma_migrations`. See [BACKUP.md](BACKUP.md).

### Rolling back Phases 7 and 8

Both migrations only add tables, so going back is:

```sql
DROP TABLE idempotency_keys;
DROP TABLE backup_records;
DROP TABLE backup_settings;
DELETE FROM _prisma_migrations
 WHERE migration_name IN ('20261217100000_idempotency', '20261217090000_backups');
```

with the app version from before Phase 7 deployed. Backup files already made stay readable by a
version that has the backup feature.

## V2 tables

| Migration                         | Adds                                                                                                                                                                                          | Rollback                                                |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `20261219010000_v2_accounts`      | Accounts for both people, Solo and Partner mode, invitations                                                                                                                                  | `database/rollback/20261219010000_v2_accounts.sql`      |
| `20261219080000_v2_collaboration` | `visibility` on schedules and tasks, roles, module permissions, `audit_logs.subject_user_id`                                                                                                  | `database/rollback/20261219080000_v2_collaboration.sql` |
| `20261219140000_v2_core_life`     | Repeating tasks, `record_history`, chore turns, measured habits, `achievements`, `challenges`                                                                                                 | `database/rollback/20261219140000_v2_core_life.sql`     |
| `20261219200000_v2_personal`      | `transactions.visibility`, `shared_expenses`, `expense_settlements`, `meal_plans.for_whom`, `meal_portions`, `food_logs.corrected_at`, `exercise_logs`, `wellness_checkins`, `wellness_goals` | `database/rollback/20261219200000_v2_personal.sql`      |

`wellness_checkins.journal_sealed` is encrypted with `HEALTH_DATA_KEY`, like health records, and
the wellness tables are left out of backups unless health records are included.

## Applying migrations

```bash
npm run db:deploy    # production and CI: apply pending migrations, no prompts
npm run db:migrate   # development: apply, detect schema changes, create new migrations
npm run db:status    # what is applied
npm run db:check     # fail if the database differs from schema.prisma (drift check)
```

`db:migrate` uses a temporary shadow database, so the MySQL user needs permission to create
databases. If it can't, create one yourself and set `SHADOW_DATABASE_URL`.

### Note on the hand-written migrations

Every migration so far (`20261214060000_init_foundation` through
`20261217100000_idempotency`) was written by hand in Prisma's exact MySQL output format, because
the build environment could not download Prisma's native schema engine. All were
applied to MySQL 8.0.46 and exercised by the integration and e2e suites (which build their databases
from these files).

**First thing to do on your machine:** check the migration against the schema with Prisma's own
diff:

```bash
npm run db:deploy   # apply the migrations to your development database
npm run db:check    # compare that database with schema.prisma
```

`db:check` prints "No difference detected" and exits with code 0 when they match. If it lists
differences, it exits with code 2. Run `npm run db:migrate -- --name align_init` to generate a
corrective migration, review the SQL, and note it in IMPLEMENTATION_STATUS.md. CI runs the same check
on every push.

## Creating a migration (later phases)

1. Edit `database/schema.prisma`.
2. `npm run db:migrate -- --name add_tasks` creates `database/migrations/<timestamp>_add_tasks/`.
3. Commit the migration together with the schema change. Never edit a migration that has been
   applied anywhere else; add a new one instead.

## Production privileges

The running app needs only data access:

```sql
CREATE USER 'sls_app'@'localhost' IDENTIFIED BY '…';
GRANT SELECT, INSERT, UPDATE, DELETE ON solo_living_schedule.* TO 'sls_app'@'localhost';
```

Run `db:deploy` with a separate user that also has `CREATE, ALTER, DROP, INDEX, REFERENCES` on the
database.

For a database on another machine, use TLS: `DATABASE_URL=mysql://…/solo_living_schedule?ssl=true`.

## Docker

`docker-compose.yml` starts MySQL 8.0 on port 3306 with the `sls` user and both databases, for
development:

```bash
docker compose up -d mysql
```

For production, `docker-compose.prod.yml` runs MySQL, the app and HTTPS together: see
[DEPLOYMENT.md](DEPLOYMENT.md). The build environment could start Docker but not download
images, so the compose files were checked with `docker compose config` and the image's install
and start steps were reproduced outside Docker, not run as containers.

## Backups

The app makes encrypted backups itself (Backup page, owner only): downloads protected by a
passphrase, automatic daily and weekly backups on the server, CSV exports, and a checked restore.
See [BACKUP.md](BACKUP.md).

A plain `mysqldump` still works as an extra copy for whoever runs the database:

```bash
mysqldump --single-transaction --routines --triggers -u sls -p solo_living_schedule > sls-backup.sql
# restore into an EMPTY database:
mysql -u sls -p solo_living_schedule < sls-backup.sql
```

Such a dump is not encrypted (health and sleep notes inside it still are, with `HEALTH_DATA_KEY`),
so store it encrypted. `.gitignore` excludes `backups/`, `*.sql.gz` and `*.slsbackup`.

## Phone alerts (`20261225000000_push`)

- `push_devices`: one row per browser that turned alerts on: its push address, its two keys, and the
  sign-in it belongs to. Signing out deletes it. Never part of a backup.
- `notifications.pushed_at`: when a notification was handed to the person's devices; each is sent at
  most once, and never when it is more than 30 minutes old or already read.
