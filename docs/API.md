# REST API (v1)

Base path: `/api/v1`. JSON in and out. Timestamps are ISO 8601 strings in UTC.

## Conventions

**Authentication.** A successful sign-in or setup sets an HttpOnly, `SameSite=Strict` session cookie
(`sls_session`, or `__Host-sls_session` when cookies are secure). Endpoints marked **auth** return
`401 UNAUTHENTICATED` without it.

**CSRF.** Every `POST`, `PUT`, `PATCH` and `DELETE` must send the header `X-CSRF-Token` with the
token from `GET /auth/csrf` (also returned by setup, login and logout). The token is bound to the
current session, so after signing in or out use the new one. A stale token returns
`403 CSRF_INVALID`. Fetch a new token and retry once.

**Errors** always look like this:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some fields are invalid",
    "details": [{ "path": "password", "message": "Use at least 12 characters" }],
    "requestId": "0d5c…"
  }
}
```

| Status | `code`                                             | Meaning                                     |
| ------ | -------------------------------------------------- | ------------------------------------------- |
| 400    | `BAD_REQUEST`, `VALIDATION_ERROR`                  | Malformed body or invalid fields            |
| 401    | `UNAUTHENTICATED`, `INVALID_CREDENTIALS`           | No valid session / wrong email or password  |
| 403    | `CSRF_INVALID`, `SETUP_TOKEN_INVALID`, `FORBIDDEN` | Missing or invalid token                    |
| 404    | `NOT_FOUND`                                        | Unknown route or record                     |
| 409    | `SETUP_COMPLETED`, `CONFLICT`                      | Owner already exists / duplicate            |
| 409    | `SCHEDULE_CONFLICT`                                | Overlaps existing items; resend confirmed   |
| 409    | `DUPLICATE_SCHEDULE`                               | Same repeating series already exists        |
| 409    | `BILL_ALREADY_PAID`                                | That due date is already paid               |
| 409    | `INSUFFICIENT_SAVINGS`                             | Withdrawal larger than the goal's balance   |
| 409    | `LINKED_RECORD`                                    | Change it from its bill, or archive instead |
| 413    | `PAYLOAD_TOO_LARGE`                                | Body over 100 KB                            |
| 423    | `ACCOUNT_LOCKED`                                   | Too many failed sign-ins. See `Retry-After` |
| 429    | `RATE_LIMITED`                                     | Slow down. See the `RateLimit` headers      |
| 503    | `SERVICE_UNAVAILABLE`                              | Database unreachable                        |
| 500    | `INTERNAL_ERROR`                                   | Unexpected. Quote the `requestId`           |

**Pagination.** List endpoints accept `page` (≥ 1, default 1) and `pageSize` (1–100, default 20) and
return `{ items, page, pageSize, total, totalPages }`.

API responses are sent with `Cache-Control: no-store`.

---

## System

### `GET /system/health`

Public. Liveness and database check. `200` when healthy, `503` when the database is down.

```json
{ "status": "ok", "version": "0.1.0", "time": "2026-12-14T06:00:00.000Z", "database": "up" }
```

## Auth

### `GET /auth/setup-status`

Public. `{ "setupRequired": true, "setupTokenRequired": false }`. `setupRequired` is `false` forever
once the owner exists.

### `GET /auth/csrf`

Public. Returns `{ "csrfToken": "…" }` and sets the matching cookie. Reuses the current token if it
is still valid, so several tabs don't invalidate each other.

### `POST /auth/setup` (CSRF, rate-limited)

Creates the single owner account and signs in. Fails with `409 SETUP_COMPLETED` once an owner exists,
even under concurrent requests.

```json
{
  "displayName": "Ana Reyes",
  "email": "ana@example.com",
  "password": "at least 12 characters",
  "setupToken": "only if SETUP_TOKEN is set"
}
```

`201` → `{ user, session, csrfToken }`. The email is trimmed and lower-cased.

### `POST /auth/login` (CSRF, rate-limited)

`{ "email", "password" }` → `200 { user, session, csrfToken }`. Wrong password and unknown email give
the same `401 INVALID_CREDENTIALS`. After `LOGIN_MAX_FAILED_ATTEMPTS` (default 5) consecutive failures
the account locks for `LOGIN_LOCKOUT_MINUTES` (default 15): `423 ACCOUNT_LOCKED` with `Retry-After`.
Any existing session on the same browser is replaced.

### `POST /auth/logout` (CSRF)

Deletes the session server-side and clears the cookie. `200 { csrfToken }` (a fresh anonymous token).

### `GET /auth/me` (auth)

`{ user: { id, email, displayName, createdAt, lastLoginAt }, session: { id, createdAt, expiresAt } }`

### `POST /auth/change-password` (auth, CSRF, rate-limited)

`{ "currentPassword", "newPassword" }` → `204`. Signs out every **other** session. A wrong current
password gives `400 VALIDATION_ERROR` with `details[0].path = "currentPassword"`.

### `GET /auth/sessions` (auth)

`{ items: [{ id, createdAt, lastSeenAt, expiresAt, userAgent, ipAddress, current }] }`. Active
sessions only, most recently used first.

### `DELETE /auth/sessions/:id` (auth, CSRF)

Signs out another device → `204`. `400` for the current session (use logout), `404` for unknown ids
or sessions that don't belong to the owner.

## Settings

### `GET /settings` (auth)

```json
{
  "profile": { "displayName": "Ana Reyes", "email": "ana@example.com" },
  "settings": {
    "timezone": "Asia/Manila",
    "currency": "PHP",
    "locale": "en-PH",
    "weekStartsOn": 1,
    "dashboardLayout": [{ "id": "schedule-today", "visible": true }]
  }
}
```

### `PATCH /settings/profile` (auth, CSRF)

`{ "displayName": "Ana R." }` → the same shape as `GET /settings`. Unknown fields are rejected.

### `GET /settings/dashboard-layout` (auth)

`{ layout: [{ id, visible }] }`, always complete and in display order.

### `PUT /settings/dashboard-layout` (auth, CSRF)

`{ "layout": [{ "id": "tasks-progress", "visible": false }, …] }` → `{ layout }`. Ids must be known
widget ids with no duplicates. Widgets you omit are appended with their default visibility.

### `DELETE /settings/dashboard-layout` (auth, CSRF)

Resets to the default layout → `{ layout }`.

### `PATCH /settings/preferences` (auth, CSRF)

`{ "weekStartsOn": 0 }` (0 = Sunday, 1 = Monday) → the same shape as `GET /settings`. Week views and
the weekly-productivity widget follow it.

## Dashboard

### `GET /dashboard` (auth)

```json
{
  "generatedAt": "…",
  "timezone": "Asia/Manila",
  "currency": "PHP",
  "owner": { "displayName": "Ana Reyes" },
  "layout": [{ "id": "account-security", "visible": true }, …],
  "widgets": [
    { "id": "account-security", "status": "ready", "data": {
        "accountCreatedAt": "…", "passwordChangedAt": "…", "currentSessionStartedAt": "…",
        "previousSignInAt": null, "failedSignInsSincePrevious": 0, "activeSessions": 1 } },
    { "id": "monthly-budget", "status": "not_implemented", "availableInPhase": 3, "phaseName": "Finance" }
  ]
}
```

Only visible widgets are included in `widgets`. A widget can also be
`{ status: "error", message }` if its data failed to load. The rest of the dashboard still works.

## Audit log

### `GET /audit-logs?page=1&pageSize=20&actor=owner|partner&area=…` (owner only)

The owner's activity history, newest first: his own security activity and everything done in the
shared workspace by either person (each entry has `actor`). `actor` filters by person; `area` by
the first part of the action (`auth`, `settings`, `partner`, `schedule`, `task`, `reminder`, `note`,
`message`, `finance`).
Also plus installation-level events with no user (such as
sign-in attempts with an unknown email).

```json
{
  "items": [
    {
      "id": "42",
      "action": "auth.login.failure",
      "metadata": { "reason": "invalid_password" },
      "ipAddress": "127.0.0.1",
      "userAgent": "…",
      "entityType": null,
      "entityId": null,
      "createdAt": "…"
    }
  ],
  "page": 1,
  "pageSize": 20,
  "total": 1,
  "totalPages": 1
}
```

Recorded actions: `auth.setup.owner_created`, `auth.login.success`, `auth.login.failure`,
`auth.account.locked`, `auth.logout`, `auth.password.changed`, `auth.password.reset_cli`,
`auth.session.revoked`, `settings.profile.updated`, `settings.dashboard_layout.updated`,
`settings.dashboard_layout.reset`, and the shared-workspace actions listed under
[Activity history](#activity-history).

---

## Search

| Request           | Notes                                                                                                                                                                                                               | Response         |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `GET /search?q=…` | `q`: 2 to 80 characters, matched as plain text in titles. Up to 5 results per kind. A partner gets only shared records, and other modules only with their permission. Health, sleep and wellness are never searched | `SearchResponse` |

## Daily management (Phase 2)

All endpoints below need **auth**, and every write needs **CSRF**. Dates are local Manila dates
(`YYYY-MM-DD`), times are local `HH:mm`, and instants in responses are UTC ISO strings.

### Time model

- A **schedule** is either a one-off item or a repeating series (`DAILY`, `WEEKLY` with weekdays,
  `MONTHLY` on the start day; months without that day are skipped). `interval` repeats every N
  periods; `until` (inclusive date) or `count` ends the series.
- Series are expanded when read and never stored as rows per day. Each occurrence has
  `originalStart` (milliseconds): the time the rule produced, which identifies it even after it is
  moved. Occurrence ids are `${scheduleId}.${originalStart}`.
- All-day items span whole local days (`endDate` inclusive) and never count as overlaps.
- Kinds: `EVENT`, or `ROUTINE` with `routinePeriod` `MORNING` / `EVENING` and an ordered list of steps.

### Overlaps and duplicates

Nothing is moved or saved silently. A create, edit or move whose times overlap existing timed items
(a repeating series is checked over the next 90 days) returns:

```json
{
  "error": {
    "code": "SCHEDULE_CONFLICT",
    "message": "This overlaps with \"Dentist\". Save anyway or pick another time.",
    "conflicts": [
      {
        "occurrenceId": "…",
        "scheduleId": "…",
        "title": "Dentist",
        "startAt": "…",
        "endAt": "…",
        "overlapsStartAt": "…"
      }
    ],
    "conflictCount": 1,
    "requestId": "…"
  }
}
```

Send the same request again with `"confirmConflicts": true` to save it anyway (at most 5 conflicts
are listed; `conflictCount` is the total). A repeating series with the same title, kind, times and
rule as an existing one whose dates overlap returns `409 DUPLICATE_SCHEDULE` with `duplicateOf` (the
existing schedule's id); edit that series instead.

### `GET /schedules?start=2026-12-14&end=2026-12-21`

Occurrences overlapping `[start, end)` (end exclusive, at most 62 days), sorted by start:
`{ start, end, timezone, occurrences: OccurrenceDTO[] }`. Each occurrence carries `id`, `scheduleId`,
`originalStart`, `startAt`, `endAt`, `allDay`, `title`, `description`, `location`, `kind`,
`routinePeriod`, `category`, `recurring`, `moved`, `reminderMinutes`, `conflictsWith` (ids of
overlapping occurrences in the range) and, for routines, `routine: { date, steps[{ id, title,
durationMinutes, position, completed }], completedCount, totalCount }`.

### `POST /schedules`

```json
{
  "kind": "EVENT",
  "title": "Dentist",
  "categoryId": "…",
  "allDay": false,
  "startDate": "2026-12-15",
  "startTime": "10:00",
  "endDate": "2026-12-15",
  "endTime": "11:00",
  "recurrence": { "frequency": "WEEKLY", "interval": 1, "weekdays": [1, 3], "until": "2027-03-31" },
  "reminderMinutes": 15,
  "location": null,
  "description": null,
  "confirmConflicts": false
}
```

`recurrence` may be `null`. Routines add `"routinePeriod": "MORNING"` and
`"steps": [{ "title": "Make the bed", "durationMinutes": 2 }]`. Events last at most 14 days.
→ `201 { schedule: ScheduleDTO, conflicts: [] }` (`conflicts` lists what was confirmed).

### `GET /schedules/:id`

`{ schedule }` with the series in local fields (`startDate`, `startTime`, `endDate`, `endTime`),
`recurrence`, a readable `recurrenceText` describing the rule, and `steps`.

### `PATCH /schedules/:id`

Edits the whole series. Send only the fields that change; they are merged with the stored series
and validated as a whole. Steps are matched by `id` (omit `id` for a new step; steps left out are
removed). Changing the times or the rule clears single-occurrence moves and deletions, because
their original times no longer exist. → `{ schedule, conflicts }`.

### `DELETE /schedules/:id`

Deletes the series with its steps, check-offs and occurrence changes → `204`.

### `PUT /schedules/:id/occurrences/:originalStart`

Reschedules one occurrence (drag and drop, or "Reschedule this one"):
`{ startDate, startTime, endDate, endTime, confirmConflicts? }` → `{ schedule, conflicts }`. A
one-off item is simply moved. An occurrence of a series is stored as an exception and can move at
most 30 days; moving it back to its original time removes the exception.

### `DELETE /schedules/:id/occurrences/:originalStart`

Deletes one occurrence of a series (or the item itself if it doesn't repeat) → `204`.

### `PUT` / `DELETE /schedules/:id/steps/:stepId/completions/:date`

Checks a routine step off, or back on, for one local date. Idempotent. Refused for future dates
and for days the routine doesn't occur. → the day's `routine` progress.

### `GET /task-categories`

The nine built-in categories (Personal, Work, Study, Exercise, Household, Shopping, Rest,
Appointments, Other) → `{ items: [{ id, slug, name, color }] }`.

### Tasks

Tasks are one-off to-dos with an optional due date (and optional time), priority (`LOW`, `MEDIUM`,
`HIGH`, `URGENT`), category, notes and reminder. A date-only task becomes overdue at the next local
midnight; a timed one at its due time. Every task carries a computed `overdue` flag.

| Endpoint                                             | Body / query                                                                      | Response                                   |
| ---------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------ |
| `GET /tasks?status=open&page=1&pageSize=100`         | `status`: `open` (default), `completed`, `all`; optional `categoryId`, `priority` | Paginated `TaskDTO` (`pageSize` up to 200) |
| `POST /tasks`                                        | `{ title, notes?, categoryId?, priority?, dueDate?, dueTime?, remindAt? }`        | `201 { task }`                             |
| `GET /tasks/:id`                                     |                                                                                   | `{ task }`                                 |
| `PATCH /tasks/:id`                                   | Any of the create fields. A new `dueDate` keeps the time; clearing it clears both | `{ task }`                                 |
| `POST /tasks/:id/complete`, `POST /tasks/:id/reopen` |                                                                                   | `{ task }` (idempotent)                    |
| `DELETE /tasks/:id`                                  |                                                                                   | `204`                                      |

Open tasks sort by due date (undated last), then priority, then age; completed tasks by completion,
newest first. `remindAt` is an ISO date-time with offset.

### Notifications

Created by the reminders job (every `REMINDERS_INTERVAL_SECONDS`, default 60): event and routine
reminders ("Gym starts in 15 minutes"), task reminders, and overdue notices. Each has a dedupe key,
so a retried or overlapping run never repeats one. After downtime the job catches up at most 24
hours, and skips occurrences that have already ended.

| Endpoint                                                 | Response                                                                                        |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `GET /notifications?page=1&pageSize=20&unreadOnly=false` | Paginated `{ id, type, title, body, link, scheduledFor, readAt, createdAt }` plus `unreadCount` |
| `GET /notifications/unread-count`                        | `{ count }` (the clients poll this every 30 seconds)                                            |
| `GET /notifications/push`                                | `{ publicKey, devices }`: the server's push identity and how many of your devices get alerts    |
| `PUT /notifications/push`                                | `{ endpoint, keys: { p256dh, auth } }` from the browser → `204`. Known push services only       |
| `POST /notifications/push/test`                          | `{ endpoint }` → `{ result: "sent" \| "gone" \| "failed" }`                                     |
| `DELETE /notifications/push`                             | `{ endpoint }` → `204`                                                                          |
| `PATCH /notifications/:id/read`                          | `{ notification }` (idempotent)                                                                 |
| `POST /notifications/read-all`                           | `{ updated }`                                                                                   |

Types: `EVENT_REMINDER`, `ROUTINE_REMINDER`, `TASK_REMINDER`, `TASK_OVERDUE`. `link` is an in-app
path such as `/schedule?view=day&date=2026-12-15`.

### Dashboard widgets added in Phase 2

`schedule-today` (`{ date, items, nextUpId }`), `tasks-progress` (`{ date, dueToday,
completedToday, overdue, percent, top }`, where `percent` is `null` when there is nothing to count)
and `weekly-productivity` (`{ weekStart, weekEnd, days[{ date, tasksCompleted,
routineStepsCompleted, routineStepsPlanned }], tasksCompleted, routineCompletionRate }`). All are
computed from real records only.

---

## Finance (Phase 3)

All need **auth**; writes need **CSRF**. **Money is always a decimal string** with two places
(`"1234.50"`), in requests and responses, never a JSON number. Requests may send `"1,250.5"`; it is
normalised. Stored as `DECIMAL(15,2)`; computed in integer centavos.

| Endpoint                                                         | Body / query                                                                                                                          | Response                                                                                                                    |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `GET /finance/options`                                           |                                                                                                                                       | Expense and income categories, bill categories, the six payment methods                                                     |
| `GET /finance/transactions`                                      | `from`, `to`, `type`, `category`, `paymentMethodId`, `q`, `page`, `pageSize` (≤100)                                                   | Paginated `TransactionDTO` plus `totals { income, expenses, net }` for the filter                                           |
| `POST /finance/transactions`                                     | `{ type, amount, category, date, description, notes?, paymentMethodId? }`                                                             | `201 { transaction }`                                                                                                       |
| `GET`/`PATCH`/`DELETE /finance/transactions/:id`                 | Partial fields for PATCH                                                                                                              | `{ transaction }` / `204`. A bill payment's expense answers `409 LINKED_RECORD`                                             |
| `GET /finance/transactions/export?from&to`                       | At most 366 days                                                                                                                      | CSV (UTF-8 with BOM). Expenses are negative; text starting with `= + - @` is prefixed with `'`                              |
| `GET /finance/summary?month=YYYY-MM`                             |                                                                                                                                       | Totals, spending by category (largest first), income and spending per day                                                   |
| `GET /budgets?month=YYYY-MM`                                     |                                                                                                                                       | `BudgetResponse`: the plan, every figure of the formula, the daily allowance, lines with percent used, alert levels reached |
| `POST /budgets`                                                  | `{ month, plannedIncome?, plannedSavings, alertLevels: [50,80,100], lines: [{ category, limit, reserved }] }`                         | Creates or replaces the month's plan → `BudgetResponse`                                                                     |
| `GET /bills?status=active\|archived\|all`                        |                                                                                                                                       | `{ items: BillDTO[] }`, overdue and soonest first, each with `nextDue` and `overdue`                                        |
| `POST /bills`, `GET`/`PATCH`/`DELETE /bills/:id`                 | `{ name, category, amount, frequency, firstDueDate, endDate?, reminderDaysBefore, paymentMethodId?, notes? }`; PATCH may set `active` | `{ bill }`; GET returns `{ bill, schedule, payments }`. Deleting a bill with payments → `409 LINKED_RECORD` (archive it)    |
| `POST /bills/:id/pay`                                            | `{ dueDate?, amount?, paidOn?, paymentMethodId?, note? }` (defaults: earliest unpaid due date, the bill's amount, today)              | `201 { payment, transaction, bill }`; a paid due date → `409 BILL_ALREADY_PAID`                                             |
| `DELETE /bills/:id/payments/:paymentId`                          |                                                                                                                                       | Undoes a payment and its expense together → `204`                                                                           |
| `GET /savings/goals?archived=false`                              |                                                                                                                                       | `{ goals, totalSaved }`; balances and milestones are computed from the ledger                                               |
| `POST /savings/goals`, `GET`/`PATCH`/`DELETE /savings/goals/:id` | `{ name, targetAmount?, targetDate?, isEmergencyFund }`; PATCH may set `archived`                                                     | `{ goal }`; GET returns `{ goal, entries }` with `balanceAfter`. A goal with entries can't be deleted                       |
| `POST /savings/entries`                                          | `{ goalId, type: CONTRIBUTION\|WITHDRAWAL, amount, date, note? }`                                                                     | `201 { entry, goal }`; overdrawing → `409 INSUFFICIENT_SAVINGS`                                                             |

**Budget formula.** Available Living Budget = income (planned, or recorded if none is planned) −
bills due in the month − planned savings − reserved essentials. Living spending excludes bill
payments (already reserved), Savings-category expenses up to the planned savings, and spending in a
reserved category up to its reserve. Daily Allowance = what remained at the start of today ÷ days
left including today, rounded down to the centavo.

**Bills.** Due dates are computed from the first due date; a bill due on the 31st falls on the last
day of shorter months. Paying writes the payment and one `BILL_PAYMENT` expense in one database
transaction; a unique (bill, due date) key makes a second payment impossible, even concurrently.
Reminders arrive at 8:00 Manila time `reminderDaysBefore` days ahead, and an overdue notice the day
after the due date. Budget alerts (`BUDGET_ALERT`) fire once per level per month; savings milestones
(`SAVINGS_MILESTONE`) once per goal and level.

Dashboard widgets added: `daily-allowance`, `monthly-budget`, `upcoming-bills`, `savings-progress`.

---

## Independent Living (Phase 4)

All need **auth**; writes need **CSRF**. **Quantities** (ingredient amounts, servings, stock, goal
amounts) are decimal strings with up to three places (`"0.25"`), computed in thousandths.
**Nutrition** is `{ kcal, protein, carbs, fat, fiber }` with kcal whole and grams to one decimal;
stored as integers (grams × 10). Money is as in Finance. Every figure is either from a label or an
estimate the owner entered (`nutritionSource` / `source`: `LABEL` or `ESTIMATE`); nothing is
looked up or invented.

### Recipes

| Endpoint                            | Body / query                                                                                                                                                                                    | Response                                                                          |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `GET /recipes`                      | `q` (name, description or ingredient), `category`, `difficulty`, `favorite`                                                                                                                     | `{ items: RecipeDTO[] }`, favorites first                                         |
| `POST /recipes`                     | `{ name, description?, category, difficulty, servings, prepMinutes, cookMinutes, temperature?, equipment[], safetyNotes?, favorite, nutrition?, nutritionSource?, ingredients[≥1], steps[≥1] }` | `201 { recipe }` with `estimatedCost` (sum of ingredient costs)                   |
| `GET`/`PATCH`/`DELETE /recipes/:id` | PATCH replaces `ingredients` or `steps` as a whole when sent                                                                                                                                    | `{ recipe }` / `204`. Planned meals keep their title when their recipe is deleted |

### Nutrition

| Endpoint                                | Body / query                                                                                                                                            | Response                                                                                                                  |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `GET`/`POST /nutrition/foods`           | `q`; `{ name, brand?, state: RAW\|COOKED\|PACKAGED, servingLabel, nutrition, source }`                                                                  | The owner's food list. Raw, cooked and packaged versions are separate foods                                               |
| `PATCH`/`DELETE /nutrition/foods/:id`   |                                                                                                                                                         | Affects future entries only                                                                                               |
| `GET`/`PUT /nutrition/targets`          | `{ kcal, protein, carbs, fat, fiber, waterMl }`, each a number or `null`                                                                                | `{ targets }`. No defaults are suggested                                                                                  |
| `GET /nutrition/day?date=`              |                                                                                                                                                         | Targets, totals, remaining, water, entries, `includesEstimates`                                                           |
| `GET /nutrition/week?date=`             |                                                                                                                                                         | Seven days and averages over the days with entries                                                                        |
| `POST /nutrition/logs`                  | `{ kind: FOOD, foodId }`, `{ kind: RECIPE, recipeId }` or `{ kind: MANUAL, name, state?, nutrition, nutritionSource }`, plus `{ date, meal, servings }` | `201 { entry }`: a **snapshot** (name and totals copied); later edits never change it. A recipe without nutrition → `400` |
| `DELETE /nutrition/logs/:id`            |                                                                                                                                                         | `204`                                                                                                                     |
| `POST /nutrition/water`, `DELETE …/:id` | `{ date, ml }` (1–5,000)                                                                                                                                | `201 { water }` / `204`                                                                                                   |

### Meal planner

| Endpoint                              | Body / query                                            | Response                                                                                                                                                |
| ------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /meal-plans?from&to`             | At most 42 days                                         | Meals, and per-day and total planned nutrition and estimated cost (`incomplete` when some meal lacks them). Skipped meals are left out of the sums      |
| `POST /meal-plans`                    | `{ date, meal, recipeId? \| title?, servings, notes? }` | `201 { plan }`, status `PLANNED`                                                                                                                        |
| `PATCH`/`DELETE /meal-plans/:id`      |                                                         | Only planned meals can be changed (`409` otherwise). Deleting keeps any nutrition entry it made                                                         |
| `POST /meal-plans/:id/eaten`          | `{ servings, logNutrition }`                            | `{ plan, entry }`. **The only way a plan becomes a meal.** Once only (`409`); with `logNutrition` it makes one `MEAL_PLAN` nutrition snapshot           |
| `POST /meal-plans/:id/skip`, `…/undo` |                                                         | `{ plan }`. Undo returns it to planned and removes the entry "eaten" made                                                                               |
| `GET /meal-plans/groceries?from&to`   |                                                         | Ingredients of still-planned recipe meals, scaled to the planned servings and merged by name and unit (units are never converted), with estimated costs |

### Groceries and inventory

| Endpoint                                       | Body / query                                                                                               | Response                                                                                                                                                          |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`/`POST /groceries/lists`                  | `{ name, notes?, items[] }`                                                                                | Lists with item counts, estimated total and actual total of ticked items                                                                                          |
| `POST /groceries/lists/from-plan`              | `{ name, from, to, subtractStock }`                                                                        | `201` A list from the meal plan, less what's in stock with the same name and unit                                                                                 |
| `GET`/`PATCH`/`DELETE /groceries/lists/:id`    |                                                                                                            | `{ list, items }`. Deleting keeps any expense it recorded                                                                                                         |
| `POST /groceries/lists/:id/items`              | `{ name, quantity?, unit?, estimatedPrice?, location, note? }`                                             | `201 { item }`                                                                                                                                                    |
| `PATCH`/`DELETE /groceries/items/:id`          | PATCH also takes `purchased`, `actualPrice`                                                                | A confirmed list can't be changed (`409`)                                                                                                                         |
| `POST /groceries/lists/:id/complete`           | `{ date, recordExpense, amount?, paymentMethodId?, addToInventory }`                                       | `{ list, transaction, inventoryUpdated }`. **Estimates never count as spending**: only this records one Groceries expense, for the amount paid. Once only (`409`) |
| `GET /inventory?location&q`, `POST /inventory` | `{ name, location: PANTRY\|FRIDGE\|FREEZER\|HOUSEHOLD, quantity, unit?, lowStockAt?, expiresOn?, notes? }` | Items with `lowStock`, `expiry` (`SOON` within 3 days, `EXPIRED`), and counts                                                                                     |
| `PATCH`/`DELETE /inventory/:id`                |                                                                                                            | A changed quantity is logged as a correction                                                                                                                      |
| `POST /inventory/:id/adjust`                   | `{ reason: USED\|DISCARDED\|ADDED, quantity, date, note? }`                                                | `{ item }`. Stock never goes below zero                                                                                                                           |
| `GET /inventory/:id/usage`                     |                                                                                                            | The last 50 changes, signed                                                                                                                                       |
| `POST /inventory/use-recipe`                   | `{ recipeId, servings, date }`                                                                             | `{ used, missing }`: ingredients taken out of matching stock, and what wasn't there                                                                               |

Notifications: `INVENTORY_ALERT` when stock first reaches its low-stock level (once a day at most),
and at 8:00 Manila time the day before an item expires.

### Household

| Endpoint                                  | Body / query                                                                                                                    | Response                                                                                           |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `GET`/`POST /household/chores`            | `{ title, category, frequency: ONCE\|DAILY\|WEEKLY\|MONTHLY, every, weekdays[], dayOfMonth, startDate, reminderTime?, notes? }` | Chores with `scheduleText`, `nextDue`, `lastDone`, `overdueSince`                                  |
| `PATCH`/`DELETE /household/chores/:id`    | PATCH may set `active`                                                                                                          | `{ chore }` / `204`                                                                                |
| `GET /household/agenda?from&to`           | At most 42 days                                                                                                                 | Due dates in the range, and overdue ones before it (one per chore; daily chores are never overdue) |
| `POST /household/chores/:id/done`         | `{ date, note? }`                                                                                                               | Only a real due date, up to 6 days early; once only (`409`)                                        |
| `DELETE /household/chores/:id/done/:date` |                                                                                                                                 | Undo                                                                                               |
| `GET /household/chores/:id/history`       |                                                                                                                                 | The last 50                                                                                        |

A monthly chore on the 31st falls on the last day of shorter months. `CHORE_REMINDER` arrives at the
chore's reminder time on each due day that isn't done yet.

### Habits and goals

| Endpoint                                               | Body / query                                                                                         | Response                                                                          |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `GET`/`POST /habits`                                   | `{ name, area, target: DAILY\|WEEKLY, timesPerWeek, restWeekdays[], startDate, routineId?, notes? }` | Habits with today's state, `streak { current, best, unit }`, this week's progress |
| `PATCH`/`DELETE /habits/:id`                           | PATCH may set `archived`                                                                             | `{ habit }` / `204`                                                               |
| `PUT /habits/:id/checkin`                              | `{ date, status: DONE\|REST\|null }`                                                                 | Not in the future or before the start. One per day                                |
| `GET /habits/:id/calendar?month=YYYY-MM`               |                                                                                                      | Each day's state: `DONE`, `REST`, `MISSED`, `OPEN`, `NOT_STARTED`, `FUTURE`       |
| `GET`/`POST /goals`                                    | `{ title, unit, target, period: TOTAL\|DAILY\|WEEKLY, startDate, deadline?, habitId?, notes? }`      | Goals with progress for the current period, percent, `reached`, `daysLeft`        |
| `GET`/`PATCH`/`DELETE /goals/:id`                      |                                                                                                      | GET adds entries and the last 8 days or weeks                                     |
| `POST /goals/:id/entries`, `DELETE /goals/entries/:id` | `{ date, amount, note? }`                                                                            | The goal's detail                                                                 |

Streaks: a daily habit's streak counts consecutive done days; planned rest weekdays and days marked
REST are skipped, and today not done yet doesn't break it. A weekly habit's streak counts weeks that
reached the target. A goal linked to a habit counts each done day as 1. Streaks measure consistency;
the app never presents them as health results.

Dashboard widgets added: `planned-meals`, `nutrition-today`, `household-reminders`,
`habit-completion`.

---

## Sleep and Health (Phase 5)

All require a session. Health responses carry `Cache-Control: no-store`. Times are Manila wall
clock (`HH:MM`); a night belongs to the date you **woke up**.

### Sleep

| Endpoint                                                             | Body / query                                                                                                                         | Response                                                                                                                                     |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /sleep/logs?from&to`                                            | Default: the last 60 days                                                                                                            | `{ items: SleepLog[] }`, newest first                                                                                                        |
| `POST /sleep/logs`                                                   | `{ date, bedtime, asleepTime?, wakeTime, awakenings?, awakeMinutes?, napMinutes?, quality? 1–5, energy? 1–5, notes?, factors? }`     | `201 { log }`. `400` for a future night, falling asleep before bed, or more minutes awake than asleep; `409` if the date already has a night |
| `PATCH`/`DELETE /sleep/logs/:id`                                     | Any fields; times are recomputed together                                                                                            | `{ log }` / `204`                                                                                                                            |
| `GET`/`PATCH /sleep/goals`                                           | `{ bedtime?, wakeTime?, durationMinutes? 60–960, windDownRoutineId?, wakeRoutineId? }` (routines must be your own ROUTINE schedules) | `{ goal }`                                                                                                                                   |
| `GET /sleep/analytics`                                               |                                                                                                                                      | Last night, this and last week, 30 days, 8 weeks, consistency (14 nights), goal, naps, observations, missing days, `goalSettings`            |
| `GET`/`POST /sleep/reminders`, `PATCH`/`DELETE /sleep/reminders/:id` | `{ kind: BEDTIME\|WIND_DOWN\|WAKE_UP, time, weekdays[], enabled }` (at most 10)                                                      | Reminders become `SLEEP_REMINDER` notifications                                                                                              |
| `GET`/`POST /sleep/imports`, `DELETE /sleep/imports/:id`             | `{ sourceName, fileName, content }` (CSV, ≤ 1 MB)                                                                                    | `201 { import, created, skipped: [{ row, reason }] }`; DELETE removes the import and its nights                                              |

`factors`: `{ caffeineCups, exerciseMinutes, stress 1–5, screenMinutes, lateMeal, room: [COMFORTABLE|TOO_HOT|TOO_COLD|NOISY|BRIGHT], alcoholDrinks }`, each optional. `sleepMinutes` is an estimate: from falling asleep (or bedtime) to waking, less minutes awake. `stages` appear only on imported nights whose file had them. Observations compare nights with and without a factor once each side has 3 nights in the last 60 days; they are not causes.

CSV columns: `date`, `bedtime`, `wake` (required); `asleep`, `awakenings`, `awake_minutes`, `quality`, `rem_minutes`, `deep_minutes`, `light_minutes`, `notes`.

### Health records

`:kind` is one of `conditions`, `allergies`, `medications`, `readings`, `symptoms`, `appointments`. Every field except the name (and a reading's value, date and time) is optional. Records come back as `{ id, kind, source: USER, data, createdAt, updatedAt }`.

| Endpoint                                | Body / query                                    | Response                                                                                 |
| --------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `GET`/`POST /health/:kind`              | See below                                       | `{ items }` / `201 { record }`                                                           |
| `PATCH /health/:kind/:id`               | The whole record again (corrections replace it) | `{ record }`                                                                             |
| `DELETE /health/records/:id`            | Any kind                                        | `204`, `404` if not yours                                                                |
| `DELETE /health/data`                   |                                                 | Deletes every health record, check, conversation, consent and the profile. Sleep is kept |
| `GET`/`PATCH /health/profile`           | `{ history?, wellnessGoals?, notes? }`          | `{ profile }`                                                                            |
| `GET /health/reports?kinds=a,b&from&to` |                                                 | CSV download (`type,date,name,details,entered_by`)                                       |
| `GET /health/summary?from&to`           |                                                 | `{ summary: { text } }`: made from your records by the app, not by AI                    |

Bodies: conditions `{ name, since?, active, notes? }`; allergies `{ name, reaction?, severity? }`; medications `{ name, dose?, schedule?, prescribedBy?, active }` (recorded as written; the app never suggests one); readings `{ type: TEMPERATURE\|BLOOD_PRESSURE\|HEART_RATE\|WEIGHT, value, value2? (diastolic), date, time }` with values outside anything physically possible refused as typing mistakes; symptoms `{ name, startedOn, endedOn?, severity? }`; appointments `{ title, date, time, provider?, location?, reason?, remindMinutesBefore? }`. Appointment reminders become `HEALTH_REMINDER` notifications that say only "Health appointment" and the time.

### Health Checker

| Endpoint                                                        | Body                                                                                                                                                                                                              | Response                                            |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `GET /health/ai/status`                                         |                                                                                                                                                                                                                   | `{ provider: none\|anthropic, consent, emergency }` |
| `GET /health/consents`, `POST /health/consents`                 | `{ kind: AI_PROCESSING, granted }`                                                                                                                                                                                | `{ consent }`                                       |
| `POST /health/ai/check`                                         | `{ conversationId?, input: { symptom, duration?: { amount, unit }, severity?, accompanying?, measurements?: { temperature, heartRate, systolic, diastolic }, answers: [{ question, answer }], includeRecords } }` | `201 { result }`                                    |
| `GET /health/ai/history`, `GET`/`DELETE /health/ai/history/:id` |                                                                                                                                                                                                                   | Conversations; one with its dated messages          |

`POST /health/ai/check` is rate limited to 20 requests per 10 minutes per client. Order of work:
the safety rules run first; emergency signs return `careLevel: EMERGENCY`, `emergency` (configured
number, service name, and the crisis line for thoughts of self-harm) and `aiStatus:
STOPPED_FOR_SAFETY` with nothing sent anywhere. Otherwise the AI is asked only when a provider is
configured **and** consent is granted; its JSON is validated, each statement filtered, and the
level of care is the higher of the rules' and the AI's. `source` is `RULES` or `AI`; `aiStatus`
says why AI was or wasn't used; `removedStatements` counts what the filter removed.

Dashboard widgets added: `sleep-summary`, `wellness-reminders`.

---

## Intelligence (Phase 6)

All responses here carry `Cache-Control: no-store`. AI endpoints use the `ai` rate limit
(20 requests per 10 minutes). They answer `503 SERVICE_UNAVAILABLE` when no AI provider is set up
("Everything else works without it") and `403 FORBIDDEN` until the owner turns AI features on.

### AI status and consent

| Method | Path           | Body / query  | Response                                                                         |
| ------ | -------------- | ------------- | -------------------------------------------------------------------------------- |
| GET    | `/ai/status`   |               | `{ status: { available, provider, enabled, decidedAt, healthAllowed, images } }` |
| PUT    | `/ai/settings` | `{ enabled }` | `{ status }` (audited as `settings.ai.changed`)                                  |

### Reports

| Method | Path                                    | Body / query                         | Response                                                                            |
| ------ | --------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------- |
| GET    | `/reports`                              | `?kind=daily\|weekly\|monthly&date=` | `{ report }` (a future date means today)                                            |
| GET    | `/reports/daily`, `/weekly`, `/monthly` | `?date=`                             | `{ report }`                                                                        |
| GET    | `/reports/history`                      |                                      | `{ items: [{ weekStart, label, savedAt, report, summary }] }` (26 newest)           |
| GET    | `/reports/recommendations`              |                                      | `{ items: [{ id, area, priority, title, basis, link }] }`                           |
| POST   | `/reports/summary`                      | `{ kind, date }`                     | `{ report, summary: { summary, highlights, dropped, generatedAt, includesSleep } }` |

`report` holds `finance`, `sleep`, `nutrition`, `meals`, `productivity`, `habits` and `gaps` (areas
with nothing recorded). Averages are `null` when there is nothing to average. The summary drops any
sentence that quotes a number not in the report; `dropped` counts them.

### Automations

| Method | Path                     | Body                             | Response                                             |
| ------ | ------------------------ | -------------------------------- | ---------------------------------------------------- |
| GET    | `/automations`           |                                  | `{ rules: [...], recent: [...] }`                    |
| PATCH  | `/automations/:kind`     | `{ enabled?, time?, weekdays? }` | same as GET; time and days only for time-based rules |
| POST   | `/automations/:kind/run` |                                  | `{ log }` (a manual run, never repeated)             |

Kinds: `morning-briefing`, `evening-review`, `habit-reminder`, `meal-prep`, `weekly-sleep-summary`,
`weekly-report` (time-based); `schedule-reminders`, `task-reminders`, `overdue-tasks`,
`bill-reminders`, `budget-alerts`, `inventory-alerts`, `chore-reminders`, `sleep-routines`,
`health-reminders` (on/off only). Runs create `AUTOMATION` notifications.

### Assistant

| Method | Path                                                | Body                           | Response                                                                                           |
| ------ | --------------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------- |
| POST   | `/ai/chat`                                          | `{ message, conversationId? }` | `{ conversation, messages: [user, assistant] }`                                                    |
| GET    | `/ai/conversations`                                 |                                | `{ items }`                                                                                        |
| GET    | `/ai/conversations/:id`                             |                                | `{ conversation, messages }`                                                                       |
| DELETE | `/ai/conversations/:id`                             |                                | `204`                                                                                              |
| POST   | `/ai/messages/:messageId/actions/:actionId/confirm` |                                | `{ message }` (action `CONFIRMED`, `FAILED`, or still `PROPOSED` after an overlap)                 |
| POST   | `/ai/messages/:messageId/actions/:actionId/dismiss` |                                | `{ message }`                                                                                      |
| GET    | `/ai/quick/:id`                                     |                                | `{ answer: { id, title, lines, link } }`, no AI (`today`, `week`, `budget`, `cook`, `suggestions`) |

An assistant message has `content`, `lookedAt` (the tools used, in plain words) and `actions`
(`create_task`, `create_event`, `add_shopping_items`, each with a `summary` and `status`).

### Cooking guide and photo estimates

| Method | Path                                    | Body                                                                                     | Response                                                                                                                                    |
| ------ | --------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/cooking/matches`                      |                                                                                          | `{ items }`: saved recipes with `coverage`, `have`, `missing`, `optional`, `usesExpiring`, `estimatedCostPerServing`                        |
| POST   | `/cooking/ideas`                        | `{ ingredients?, useStock?, servings?, budgetPerServing?, difficulty?, dish? }`          | `{ ideas: [{ recipe, substitutions }], note, generatedAt }`; each `recipe` is a valid `POST /recipes` body with `nutritionSource: ESTIMATE` |
| POST   | `/nutrition/analyze-photo`              | `{ meal, image (base64), mediaType }` (up to 4 MB; this route accepts bodies up to 6 MB) | `201 { analysis: { id, meal, status: PENDING, items, notes } }`                                                                             |
| POST   | `/nutrition/photo-analyses/:id/confirm` | `{ date, meal, items: [{ name, nutrition }] }`                                           | `{ logged }`: entries saved with `nutritionSource: ESTIMATE`                                                                                |
| POST   | `/nutrition/photo-analyses/:id/discard` |                                                                                          | `204`                                                                                                                                       |

Dashboard widget added: `smart-suggestions`.

---

## Endpoints from the specification not built yet

The specification's `POST /sleep/analyze` (an AI
sleep coach) is not built; `GET /sleep/analytics` and the weekly sleep summary give the figures, and
the assistant can describe logged sleep when the owner allows it.

---

## V2 accounts (Solo and Partner mode)

### Spaces

Every request works in one **space**. Without a header it is the signed-in person's own life
(`personal`), where they are the `OWNER` of their own records. Someone who accepted a partner
invitation can send `x-sls-space: workspace` to work in that person's workspace as the `PARTNER`
(the routes and permissions below, unchanged). `GET /events` takes `?space=workspace` instead,
because EventSource can't send headers. A `workspace` request from someone who is no longer a
partner gets `403 WORKSPACE_UNAVAILABLE`, except `/auth/*` and `/system/*`, which answer from the
personal space so the app can switch back. `GET /auth/me` returns `space` and `partnerOf`
(`{ ownerId, ownerName }` or null).

### Sign-up, email and password reset (public, rate-limited)

- `POST /auth/register` `{ displayName, username, email, password, confirmPassword,
dateOfBirth?, timezone, currency, setupToken?, invitationToken? }` → `201`, signed in. The first
  account is the administrator (`user.isAdmin`) and needs `setupToken` when `SETUP_TOKEN` is set.
  With `REGISTRATION=invite-only`, later sign-ups need an `invitationToken` for the same email
  (`403 REGISTRATION_CLOSED` otherwise). Field errors for a taken email or username.
- `POST /auth/login` `{ identifier, password }` (email or username; `{ email }` still works).
- `POST /auth/verify-email` `{ token }`; `POST /auth/resend-verification` (signed in; one a minute).
- `POST /auth/forgot-password` `{ email }` → `202`, the same answer whether or not the account
  exists. `POST /auth/reset-password` `{ token, password, confirmPassword }` → `204`; every
  session ends. Links are one-use, stored as SHA-256 only, and expire (48 hours, 60 minutes).
  Invalid or used links: `400 LINK_INVALID`.
- `GET /auth/setup-status` adds `registration` and `emailDelivery`.

### Setup wizard and profile (signed in)

- `POST /auth/complete-setup` `{ mode: "SOLO" | "PARTNER", workspaceName? }` → `204`.
- `GET /users/me/profile`, `PATCH /users/me/profile` `{ displayName?, username?, dateOfBirth?,
timezone?, currency? }`.
- `PUT /users/me/avatar` `{ dataUrl }` (PNG, JPEG or WebP up to 1 MB; the bytes are checked),
  `DELETE /users/me/avatar`, `GET /users/:id/avatar` (yourself or your connected partner only;
  `404` for anyone else).

### Partnerships

- `POST /workspace/invitations` adds `delivery: "LINK" | "EMAIL"` (`409 EMAIL_NOT_CONFIGURED`
  without SMTP). The invited person may already have an account.
- `POST /workspace/join` `{ token }` (personal space): accept with the signed-in account. The
  account's email must be the invited one (`403`). One active partnership per person, either way:
  `409 ALREADY_CONNECTED`.
- `POST /workspace/leave` (personal space): the partner leaves; their own records stay.
- `POST /auth/accept-invitation` still creates a new account from an invitation; if the email
  already has an account: `409 ACCOUNT_EXISTS` (sign in and use `/workspace/join`).
- `GET /workspace` adds `type`, `name`, `emailDelivery` and `partnerElsewhere`.
- `/backup/*` is for the administrator only.

## V2 collaboration (Phase 2)

### Private and shared records

Schedules and tasks have `visibility: "PRIVATE" | "SHARED"` (in every DTO, and accepted by the
create and update bodies).

- A partner working in the owner's workspace sees, changes, deletes, discusses and is notified
  about `SHARED` records only. A private record answers `404` by id, and a note linked to one
  answers `400` ("not in your shared workspace"). The Command Center counts shared records only.
- What a partner adds in the owner's workspace is always `SHARED`; only the owner of the records
  can change `visibility` (a partner's change is ignored).
- New records default to `SHARED` for an owner, and to `PRIVATE` for someone who is a partner in
  another workspace (in their own space). When someone joins as a partner, every schedule and
  task they already had becomes `PRIVATE`: their life before joining stays theirs.
- Private records never notify the other person and never appear on the Together page.

### Roles

`PATCH /workspace/role` (owner) `{ role: "PARTNER" | "VIEWER" | "HOUSEHOLD" | "CUSTOM", name? }`.
A preset sets every permission at once (`VIEWER`: `schedule.view`, `events.view`,
`productivity.view`; `HOUSEHOLD`: the Partner defaults plus meals, groceries and household).
`CUSTOM` keeps the current permissions and names them (`name`, up to 40 characters). Changing a
permission afterwards turns the role into `CUSTOM`, or back into the preset it now matches.
`GET /workspace` returns `partnerRole` and `partnerRoleName`; `GET /auth/me` returns
`access.roleLabel` (e.g. `"Household helper"`, `"Caregiver"`).

### Shared modules

With the right permission a partner works on the owner's records in these areas (everything
else stays `403`):

| Permission         | Areas                                        |
| ------------------ | -------------------------------------------- |
| `meals.manage`     | `/recipes`, `/meal-plans`                    |
| `groceries.manage` | `/groceries`, `/inventory`                   |
| `nutrition.manage` | `/nutrition` (not photo analysis)            |
| `household.manage` | `/household`                                 |
| `habits.manage`    | `/habits`, `/goals`                          |
| `sleep.manage`     | `/sleep`                                     |
| `finance.manage`   | `/finance`, `/budgets`, `/bills`, `/savings` |
| `analytics.view`   | `/reports` (not the AI summary)              |
| `ai.access`        | locked: AI features are never shared yet     |

Steps that reach into another module need that module's permission too: completing a grocery
list with `recordExpense` needs `finance.manage`, marking a meal eaten with `logNutrition` needs
`nutrition.manage`, and a grocery list from the meal plan needs `meals.manage`. `/health`,
`/backup`, `/ai`, `/cooking` and the dashboard are never shared. A partner's changes in these
areas are recorded (`partner.module.changed`) for the activity feed and announced on the live
channel (`workspace` topic).

### Together (`/together`, signed in)

About the partnership, from the signed-in person's side; the space header is ignored.

- `GET /together` → `{ connected, myRole, roleLabel, since, me, partner, waitingForPartner,
today: { mine, theirs, together, chores }, openTasks: { mine, theirs, together }, freeTogether }`.
- `GET /together/timeline?start=YYYY-MM-DD&end=YYYY-MM-DD` (end exclusive, at most 42 days) →
  `{ items, free }`. Items are the viewer's own schedules and tasks (private ones included), the
  other person's `SHARED` ones, and the workspace owner's chores; each has `side`: `mine`,
  `theirs`, `together` (made by or for the other person) or `household`. A partner sees the
  owner's records only within `schedule.view`, `events.view`, the task permissions and
  `household.manage`. `link` opens the item (with `?space=workspace` for the partner's view of
  the owner's workspace), or is `null` when the viewer can't open it.
- `free`: gaps of at least an hour between 08:00 and 22:00 Manila time (from now, today) when
  neither person has anything the viewer can see planned. The other person's private plans don't
  count: they're private.
- `GET /together/feed?cursor=` → `{ items, nextCursor }`, 25 at a time, newest first, since the
  partnership began: what either person did in the shared workspace, each person's shared
  schedules and tasks (while they're still shared), joining, leaving, role and permission
  changes. Repeated module changes within 30 minutes are one line. Each item has `actor`
  (`me`/`partner`), `actorName`, `text` (`"added “Workout” to your schedule"`), `kind`, `whose`
  and `link`.

## V2 intelligence (Phase 5)

| Method | Path                                                          | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------ | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/schedules/optimize?date=YYYY-MM-DD`                         | `{ date, headline, summary, suggestions }`. Each suggestion has `kind` (`move`, `task-time`, `overload`, `break`), `title`, `reason`, and for `move` the occurrence (`scheduleId`, `originalStart`) and new `startTime`/`endTime`, for `task-time` the task and `time`. Changes nothing: apply a move with `PUT /schedules/:id/occurrences/:originalStart`, a task time with `PATCH /tasks/:id`. Needs `schedule.view` for a partner, who sees only shared items |
| GET    | `/meal-plans/suggest?date=&people=1\|2&slots=BREAKFAST,LUNCH` | `{ items, alreadyPlanned, perPerson, targets, note }`; targets are the caller's own; stock is used only with `groceries.manage`. Changes nothing                                                                                                                                                                                                                                                                                                                 |
| GET    | `/ai/quick/better`                                            | The optimiser's answer for today, without AI                                                                                                                                                                                                                                                                                                                                                                                                                     |

Dashboard layout items accept `size` (`sm`, `md`, `lg`); new widgets `daily-summary`,
`partner-activity`, `shared-expenses` and `wellness-week`. The assistant can now propose
`move_event` and `plan_meals` actions, confirmed with
`POST /ai/messages/:messageId/actions/:actionId/confirm` like the others.

## V2 personal management (Phase 4)

### Private and shared transactions

Transactions accept and return `visibility` (`PRIVATE` or `SHARED`); a new one is private unless
the owner says otherwise. A partner working in the owner's workspace sees and changes only shared
ones (lists, totals, `/finance/summary`, budgets and exports included); what they add is always
shared, and only the owner may change `visibility` (403 otherwise). `sharedExpenseId` is set on a
transaction that is someone's share of a shared expense.

### Shared expenses (`/shared-expenses`)

The pair's ledger; it ignores `x-sls-space` and works for the signed-in person. Writing needs
`expenses.share` for a partner (reading doesn't).

| Method | Path                               | Body / query                                                                                                                                                                                              | Answer                                                                                                                               |
| ------ | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/shared-expenses`                 | `month=YYYY-MM`                                                                                                                                                                                           | `connected`, `balance` (positive: the other owes you), `balanceText`, `mayEdit`, `items`, `settlements`, `monthTotals`, `byCategory` |
| POST   | `/shared-expenses`                 | `date`, `description`, `category` (expense), `amount`, `paidBy` (`ME`/`THEM`), `split` (`EQUAL`, `PERCENT` + `payerPercent`, `EXACT` + `payerShare`, `PAYER_ONLY`, `OTHER_ONLY`), `notes`, `addToMyBooks` | 201 `{ expense }`; 409 without a partner                                                                                             |
| PATCH  | `/shared-expenses/:id`             | any of the above                                                                                                                                                                                          | `{ expense }`; amounts can't change once a share is in someone's books (409)                                                         |
| POST   | `/shared-expenses/:id/my-books`    | —                                                                                                                                                                                                         | adds your share to your own expenses (private), once                                                                                 |
| DELETE | `/shared-expenses/:id`             | —                                                                                                                                                                                                         | 204; shares already in someone's books stay there                                                                                    |
| POST   | `/shared-expenses/settlements`     | `direction` (`I_PAID`/`THEY_PAID`), `amount`, `date`, `note`                                                                                                                                              | 201 `{ settlement }`                                                                                                                 |
| DELETE | `/shared-expenses/settlements/:id` | —                                                                                                                                                                                                         | 204                                                                                                                                  |

Each expense carries `myShare`, `theirShare`, `effect` (what it moves between you), `inMyBooks` and
`inTheirBooks`. An equal split gives an odd centavo to the payer.

### Shared meals and corrections

`POST/PATCH /meal-plans` accept `forWhom` (`OWNER`, `PARTNER`, `BOTH`; default `BOTH` once there is
a partner, and only `OWNER` without one). Plans return `forWhom`, `eaters` (each person's planned
servings and whether they ate it) and `mayMarkEaten`; `foodLogId` is the viewer's own entry. `POST
/meal-plans/:id/eaten` records the caller's own portion and logs it to the caller's own nutrition
record; `undo` removes only the caller's part. `GET /meal-plans` adds `mine`: the caller's planned
intake per day against their own targets.

`PATCH /nutrition/logs/:id` (`name`, `meal`, `servings`, `nutrition`): new `nutrition` totals
replace the logged numbers and set `correctedAt`; new `servings` alone rescale them.

### Wellness (`/wellness`)

Personal only; a partner in someone else's workspace gets 403.

| Method     | Path                              | Notes                                                                                                                         |
| ---------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| GET        | `/wellness/today`                 | today's check-in, exercise, water and goals                                                                                   |
| GET        | `/wellness/week?start=YYYY-MM-DD` | the week containing `start`: days (sleep, water, exercise, active minutes, check-in), totals, goals, `insights`, `disclaimer` |
| GET/PUT    | `/wellness/goals`                 | `activeMinutesWeek`, `activeDaysWeek`, `checkinReminder` (HH:MM)                                                              |
| GET/POST   | `/wellness/exercise`              | `from`/`to`; `date`, `activity`, `name`, `minutes` (1–600), `intensity`                                                       |
| PUT/DELETE | `/wellness/exercise/:id`          |                                                                                                                               |
| GET        | `/wellness/checkins`              | `from`/`to`                                                                                                                   |
| PUT        | `/wellness/checkins`              | `date`, `mood`, `energy`, `stress` (1–5), `journal` (sealed); one per day, saving again replaces it                           |
| DELETE     | `/wellness/checkins/:date`        |                                                                                                                               |

Active minutes count moderate minutes once and vigorous ones twice; light activity is shown but
doesn't count. Exercise and check-ins can be logged up to 60 days back, never ahead.

## V2 core life management (Phase 3)

### Repeating tasks

Tasks accept `recurrence` (the schedule rule: `frequency` DAILY, WEEKLY or MONTHLY, `interval`,
`weekdays`, `until` or `count`); it needs a due date. Completing a repeating task
(`POST /tasks/:id/complete`) answers `{ task, next }`: the next task of the series, due on the
rule's next date after the old due date, or after yesterday when it was late (missed days don't
pile up). The reminder moves with it. `count` counts tasks in the series. Reopening takes the next
one back while nobody has changed it. `TaskDTO` adds `recurrence`, `recurrenceText` and
`seriesIndex`.

### History and comments

- `GET /tasks/:id/history` and `GET /schedules/:id/history` → `{ items }`, newest first: who
  (`actor`), `action` (`created`, `updated`, `moved`, `completed`, `reopened`, `status`,
  `deleted`) and `changes` (`{ field, label, from, to }`, values as shown, e.g.
  `"Priority: Medium → Urgent"`). Readable by whoever can read the record (a partner: shared ones
  only). An edit that changes nothing isn't recorded.
- Comments are the record's discussion (`/messages` with `threadType` `TASK` or `SCHEDULE`), now
  shown in the task and event dialogs for everyone. A comment on a private record never notifies
  the partner.

### Overlaps

`409 SCHEDULE_CONFLICT` adds `suggestions`: up to three free times of the same length that day
(or the next), between 06:00 and 22:00, nearest the time asked for, counting only what the caller
can see. When an overlap is saved anyway, the other person gets `SCHEDULE_CONFLICT` if it affects
them: always for a partner's change in the owner's calendar; for the owner's change, when what it
overlaps is shared and theirs (made by or for them).

### Shared household checklist

Chores accept `assignment`: `ANYONE` (default), `OWNER`, `PARTNER` or `TAKE_TURNS` (the owner
does the first due date, then they alternate). `PARTNER` and `TAKE_TURNS` need a partner (`400`).
Occurrences add `turn` and `completedBy`; chores add `assignment` and `nextTurn`; completions add
`completedBy`. A chore reminder goes to whoever it's for that day (the partner needs
`household.manage`, otherwise it goes to the owner).

### Habits, trackers and achievements

- Habits accept `unit` (`minutes`, `pages`, `sessions`, `km`, `glasses`, `times`), `dailyTarget`
  (needs a unit) and `reminderTime`. New areas: `reading`, `study`, `learning`.
- `PUT /habits/:id/checkin` accepts `amount` instead of `status`: the day is done once it reaches
  the target (any amount without one), otherwise partial (it neither counts nor breaks a streak).
  `HabitDTO` adds `unit`, `dailyTarget`, `todayAmount`, `weekAmount`, `reminderTime` and
  `percent30` (done against due over the last 30 days).
- `GET /habits/trackers` → totals of measured habits by area and unit, this week and this month.
- A goal linked to a habit, in the habit's own unit, adds up the amounts logged.
- `GET /achievements` (the signed-in person's own, in either space) → the catalogue with
  `earnedAt` and progress (`current` of `target`). Achievements are checked after check-ins,
  goal entries, completed tasks and challenge days, awarded once, with an `ACHIEVEMENT`
  notification.

### Shared challenges (`/challenges`, signed in)

For two connected people (a partner needs `challenges.join`, on by default). Like `/together`,
resolved from the partnership, whichever space.

- `GET /challenges` → `{ connected, items }` (active first).
- `POST /challenges` `{ title, area, days (3–90), startDate (today to 60 days ahead), unit?,
dailyTarget? }` → `201 { challenge }`; both people take part; the other gets
  `CHALLENGE_UPDATE`. Without a partner: `409`.
- `PUT /challenges/:id/checkin` `{ date, done, amount? }`: for the caller only, not in the future
  or outside the challenge. A measured day counts once it reaches the target. Doing every day
  earns "Challenge complete" and tells the other person.
- `DELETE /challenges/:id`: the person who started it, or the workspace owner.
- Each item: `status` (`UPCOMING`, `ACTIVE`, `FINISHED`), `dayNumber`, and per participant
  `daysDone`, `streak`, `percent`, `todayDone`, `todayAmount`, `completed`.
- The Together feed shows challenges started and days done.

### Notifications

New types (each can be switched off in Settings): `HABIT_REMINDER` (at a habit's time while it
isn't done), `MEAL_REMINDER` (30 minutes before breakfast 07:30, lunch 12:00, snack 15:30 or
dinner 18:30 when a meal is planned and not eaten), `INVITATION`, `SCHEDULE_CONFLICT`,
`ACHIEVEMENT` and `CHALLENGE_UPDATE`. The daily summaries are the existing morning briefing and
evening review (Automations). Each person's own choices apply, also to a reminder that another
account's records send them.

### Invitations inside the app

Someone invited at an email that already has an account with a confirmed address also gets an
`INVITATION` notification. `GET /invitations/mine` (signed in) lists pending invitations to the
confirmed email; `POST /invitations/:id/accept` (`201`, like `/workspace/join`) and
`POST /invitations/:id/decline` (`204`) answer one. Anyone else gets `404`.

## Shared partner workspace

The owner invites one partner, who signs in with her own account and works on the owner's
schedule, tasks and notes within the permissions he sets. Access is resolved on the server for
every request; nothing relies on what the screen hides.

### Roles and the default-deny rule

`GET /auth/me` returns `access`:

```json
{
  "role": "PARTNER",
  "workspaceId": "…",
  "ownerId": "…",
  "ownerName": "Allan",
  "partner": { "id": "…", "displayName": "Bea" },
  "permissions": ["schedule.view", "schedule.create", "…"]
}
```

A partner may call only `/auth`, `/system`, `/invitations`, `/notifications`, `/settings` (her
own profile, password and preferences), `/schedules`, `/tasks`, `/task-categories`, `/events`,
`/partner`, `/together`, `/notes`, `/messages` and `/finance` (only with `finance.manage`), plus
(V2) the shared modules above with their permissions. Everything else answers `403 FORBIDDEN`,
whatever the URL: dashboard, AI, health, backups, the audit log and changes to `/workspace`. Inside the shared
areas, each action checks its permission and answers `403` with
`"<owner> hasn't given your account permission to do this."`

| Permission                                             | Default | Allows                                                                         |
| ------------------------------------------------------ | ------- | ------------------------------------------------------------------------------ |
| `schedule.view`                                        | on      | Reading schedules (today only without `events.view`)                           |
| `schedule.create`                                      | on      | `POST /schedules`                                                              |
| `schedule.edit`                                        | on      | Editing titles and details, statuses, routine steps                            |
| `schedule.reschedule`                                  | on      | Changing times (in an edit, a move, or a drag)                                 |
| `schedule.delete`                                      | on      | Deleting, with `?confirm=true` (otherwise `409 CONFIRMATION_REQUIRED`)         |
| `reminders.manage`                                     | on      | Setting or changing reminders on events, routines and tasks                    |
| `tasks.assign`                                         | on      | Creating tasks, assigning them, deleting tasks she created (with confirmation) |
| `tasks.progress`                                       | on      | Editing tasks and marking them done or not done                                |
| `notes.add`                                            | on      | Posting notes and messages                                                     |
| `productivity.view`                                    | on      | Consistency figures in the Command Center; reading tasks                       |
| `routines.suggest`                                     | on      | Posting suggestions                                                            |
| `events.view`                                          | on      | Seeing days other than today                                                   |
| `finance.manage`                                       | off     | `/finance`, and (V2) budgets, bills and savings                                |
| V2 module permissions (meals, groceries, …)            | off     | See [Shared modules](#shared-modules)                                          |
| `security.manage`, `account.delete`, `system.settings` | locked  | Never granted                                                                  |

Permission checks look at what an edit really changes: a form that sends unchanged times or
reminders back does not need `schedule.reschedule` or `reminders.manage`.

### Workspace (owner only)

- `GET /workspace`: `{ workspaceId, partner, invitations, permissions }`.
- `POST /workspace/invitations` `{ email, name? }` → `201 { invitation, link }`. The link
  (`<origin>/join#<token>`) is shown once; only the token's SHA-256 is stored. It works once, for
  7 days; a new invitation cancels pending ones. Email already used by another account → `409`.
- `DELETE /workspace/invitations/:id`: cancel.
- `PATCH /workspace/permissions` `{ permissions: { "schedule.delete": false } }`. Unknown or
  locked keys → `400`.
- `POST /workspace/partner/revoke`: ends her sessions at once and closes her live connection
  (`event: revoked`). Her additions stay, with her name. Inviting the same email again reactivates
  the same account.

### Joining (public, rate-limited)

- `POST /invitations/preview` `{ token }` → `{ invitation: { valid, reason, ownerName, email, expiresAt } }`
  (`reason`: `unknown`, `expired`, `used`, `revoked`).
- `POST /auth/accept-invitation` `{ token, displayName, password }` → `201`, signed in, same body as
  sign-in. Invalid tokens → `400 INVITATION_INVALID`.

A removed partner who tries to sign in gets the same `401` as a wrong password; the owner's
history records the reason `access_removed`.

### Shared schedules and tasks

The existing routes (see Phase 2), with:

- Schedules: `status` (`PENDING`, `COMPLETED`, `POSTPONED`, `CANCELLED`), `priority`, `assigneeId`
  (null = the owner), and `createdBy`, `updatedBy`, `assignee`, `createdAt`, `updatedAt` on schedules
  and occurrences.
- `PUT /schedules/:id/occurrences/:originalStart/status` `{ status }`: a one-time event's status,
  or one occurrence of a series.
- Tasks: `assigneeId`, and `createdBy`, `updatedBy`, `assignee`, `completedBy`;
  `GET /tasks?createdBy=partner|owner`.
- Every change notifies the other person (`SCHEDULE_CHANGE`, `TASK_UPDATE`) if their preferences
  allow it, is recorded with its actor, and is pushed live.

### Live updates

`GET /events` (Server-Sent Events, same session cookie). Events: `ready`, `change`
`{ "topic": "schedules|tasks|notes|messages|notifications|workspace|finance", "actorId": "…" }`,
and `revoked` (then the stream ends). Events carry no record content; screens refetch. A comment
heartbeat every 25 s.

### Command Center

`GET /partner/command-center` (owner or partner) → today in the owner's time zone, built from
records and the caller's permissions: `schedule` (`current`, `upcoming` (today, plus tomorrow with
`events.view`), `missed` (ended, still pending), `completed`), `tasks` (`overdue`, `dueToday`,
`open` (8, by priority), `completedToday`, `openCount`), `reminders` (next 24 hours), `consistency`
(last 7 days: activities done, routine steps, tasks finished, by category; `null` without
`productivity.view`) and `notes` counts. Blocks the caller may not see are `null`.

### Notes

- `GET /notes?status=open|all&kind=…` → `{ notes }` (pinned first, then newest).
- `POST /notes` `{ kind: MESSAGE|SUGGESTION|REMINDER|INSTRUCTION|JOURNAL, title?, body, important?, scheduleId?, taskId? }`.
  Suggestions need `routines.suggest`; other kinds `notes.add`. Linked records must be in the
  workspace. The other person gets `NOTE_POSTED` (not for a journal entry unless important).
- `PATCH /notes/:id` `{ title?, body?, important?, pinned?, status? }`. Only the author changes the
  words; only the owner accepts or declines a suggestion; either may pin or mark done. The author
  is notified when the other person answers.
- `DELETE /notes/:id`: the author, or the owner. Its discussion goes with it.

### Messages

- `GET /messages/threads` → discussions with messages (general first, then newest activity),
  hiding schedule or task discussions the caller may not see.
- `GET /messages?threadType=GENERAL|SCHEDULE|TASK|NOTE&threadId=…` → `{ title, messages }` (last
  100, oldest first). `GENERAL` has no id; the others need one in the workspace.
- `POST /messages` `{ threadType, threadId, body }` (owner, or `notes.add`) → `MESSAGE_RECEIVED`
  for the other person.
- `PATCH /messages/:id` `{ body }`, `DELETE /messages/:id`: the author only.
- `POST /messages/:id/reactions` `{ emoji }`: one of 👍 ❤️ ✅ 😂 🙏 👀; toggles.

### Notification preferences

`GET` / `PATCH /notifications/preferences` `{ types: { NOTE_POSTED: false }, browser, email }`.
Each person's own. Reminders (including `DEADLINE_SOON`, sent to the owner 24 hours before a task
is due) respect them too. `email` is stored until a mail server is configured; no email is sent.

### Activity history

Shared actions recorded in `audit_logs` with the acting person: `partner.invitation.created`,
`partner.invitation.revoked`, `partner.invitation.accepted`, `partner.access.revoked`,
`partner.permissions.changed`, `schedule.created`, `schedule.updated`, `schedule.moved`,
`schedule.deleted`, `task.created`, `task.updated`, `task.completed`, `task.reopened`,
`task.deleted`, `reminder.set`, `note.created`, `note.updated`, `note.deleted`, `message.sent`,
`finance.transaction.created`, `finance.transaction.updated`, `finance.transaction.deleted`.
Metadata holds titles and field names only; never passwords, tokens or message text.

---

## Backup (Phase 8)

Owner only (**auth**, owner). Export, restore and erase use the sign-in rate limiter and need the
account `password`. File format and recovery steps: [BACKUP.md](BACKUP.md).

| Method  | Path                       | Body                                                                   | Result                                                                                                                                                                                                                                                                                    |
| ------- | -------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`   | `/backup`                  |                                                                        | `{ automatic: { available, keyFromDevelopment, enabled, includeSensitive, sensitiveConsentAt, hour, weeklyDay, keepDaily, keepWeekly }, files[] }`: whether automatic backups can run, their settings, and the stored backups (newest first)                                              |
| `PATCH` | `/backup/settings`         | `{ autoEnabled?, includeSensitive?, sensitiveConsent? }`               | Updated settings. `includeSensitive: true` needs `sensitiveConsent: true`. Audit `backup.settings.changed`                                                                                                                                                                                |
| `POST`  | `/backup/export`           | `{ passphrase, includeSensitive?, sensitiveConsent?, password }`       | The `.slsbackup` file (`application/octet-stream`, attachment). Passphrase at least 12 characters; health and sleep records only with `sensitiveConsent: true`. Audit `backup.exported`                                                                                                   |
| `POST`  | `/backup/restore`          | `{ file?, storedId?, passphrase?, password, dryRun = true, confirm? }` | With `dryRun` (the default): `{ preview }`, changing nothing. With `dryRun: false` and `confirm: "REPLACE"`: `{ restored: true, rows }`; every session ends and the cookie is cleared. `file` is the backup as base64 (up to 90 MB of JSON); `storedId` picks an automatic backup instead |
| `POST`  | `/backup/erase`            | `{ password, confirm: "DELETE EVERYTHING", deleteServerBackups? }`     | Deletes every record, the owner included; the app returns to first-run setup                                                                                                                                                                                                              |
| `GET`   | `/backup/files/:id`        |                                                                        | Downloads a stored automatic backup. Audit `backup.downloaded`                                                                                                                                                                                                                            |
| `POST`  | `/backup/files/:id/verify` |                                                                        | Re-reads and decrypts the stored file: `{ file }` with the new status                                                                                                                                                                                                                     |

The preview:

```json
{
  "createdAt": "2026-12-16T15:41:52.430Z",
  "origin": "MANUAL",
  "includesSensitive": false,
  "schemaMatches": true,
  "totalRows": 4123,
  "highlights": [{ "table": "tasks", "label": "Tasks", "now": 600, "inBackup": 598 }],
  "keptSensitive": true
}
```

`schemaMatches: false` means the file was made for a different database structure (or lists
columns the tables don't have); restoring it returns `409`. A different `HEALTH_DATA_KEY` also
returns `409`. While a restore runs, every other API call returns `503 SERVICE_UNAVAILABLE`.
`keptSensitive` says the current health and sleep records stay because the backup
doesn't hold any.

Errors: `400 VALIDATION_ERROR` with the field named (missing confirmation, short passphrase, no
consent, wrong password, wrong passphrase, a damaged or changed file, not a backup file);
`409 CONFLICT` (structure or health key mismatch, a restore already running, or an automatic
backup action on a server without `BACKUP_KEY`); `404` for a stored backup that is gone.

## Offline changes: `Idempotency-Key` (Phase 7)

Any `POST`, `PUT`, `PATCH` or `DELETE` may send `Idempotency-Key: <16–64 characters of A–Z, a–z,
0–9, _ or ->`. The web app sends one with every change it saved while offline, so a change that
is sent twice is applied once.

- The first request with a key runs normally and its response is stored for 7 days, per user.
- The same key with the same method, path and body returns the stored response, with the header
  `Idempotent-Replayed: true`.
- The same key with a different body returns `409` "This change key was already used for a
  different change."
- The same key while the first request is still running returns `409` "This change is being
  saved. Try again in a moment."
- A `5xx` response is not stored, so the change can be retried.

CSRF and permission checks apply as usual. Keys are separate per user.
