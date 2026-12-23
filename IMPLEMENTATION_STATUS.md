# Implementation status

_Last updated: 19 December 2026 (session 16: V2 Phase 6, V2 complete)_

| Phase | Name               | Status                                                             |
| ----- | ------------------ | ------------------------------------------------------------------ |
| 1     | Foundation         | **Complete, tested**                                               |
| 2     | Daily Management   | **Complete, tested**                                               |
| 3     | Finance            | **Complete, tested**                                               |
| 4     | Independent Living | **Complete, tested**                                               |
| 5     | Sleep and Health   | **Complete, tested**                                               |
| 6     | Intelligence       | **Complete, tested**                                               |
| +     | Shared partner     | **Complete, tested**                                               |
| 7     | Windows            | **Complete, tested** (installer built by CI only; see limitations) |
| 8     | Finalization       | **Complete, tested**                                               |

All eight phases are built and tested, and all 22 modules work. What could not be verified in the
build environment is listed under the Phases 7 and 8 limitations below: chiefly, the Windows
**installer** (NSIS) was not built here (the portable zip was), and the Docker images were not run
as containers here (their install and start steps were reproduced and run).

The **Shared Partner Assistant System** (an upgrade on top of Phases 1–6) is complete in the
self-hosted edition: the owner invites one partner, who helps from her own account and her own
Assistant Command Center, within permissions the server enforces.

The app also runs inside Claude as a private artifact (the **Claude edition**, see
[docs/CLAUDE_EDITION.md](docs/CLAUDE_EDITION.md)). It covers Phases 1–6 without a server; backups
and offline use need the self-hosted edition.

To host it for free, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

---

## Master redesign (24 December 2026)

New design and motion system, app frame, search, quick create, calendar tools and repairs, on the
`redesign` branch and **not published**. Findings, changes, tests and known limits:
[docs/AUDIT_2026-12.md](docs/AUDIT_2026-12.md). Motion rules: [docs/MOTION.md](docs/MOTION.md).

---

## Free on-device app (GitHub Pages), V2 update

The Claude edition's app, built with `--mode device` and published at
https://darkninjasea.github.io/solo-living-schedule/ ([docs/ON_DEVICE_APP.md](docs/ON_DEVICE_APP.md)).

- Records stay in the same IndexedDB database the first published version used, so the update keeps
  everything already saved (checked with the old version's real records, and with a window left
  open on the old version during the update).
- Backup & Restore with one JSON file, installable (manifest and icons), works offline after the
  first visit, open windows kept in step. AI says plainly that it is only in the Claude version.
- Tests: the new `device-edition` Playwright project runs the whole Claude-edition suite against
  this build plus 5 device-only tests (old records, backup to another device, two windows,
  install and offline, wording). Full browser run: **82 passed, 1 skipped** (the Claude-only Health
  Checker AI test). Unit 245 / 245, typecheck, ESLint (0 errors) and Prettier clean.

---

## V2 Phase 6: Production

| Area                   | Item                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Status                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- |
| Security testing       | `security-v2.test.ts`: another account probing every V2 record type by id (tasks, events, transactions, exercise, shared expenses, meals, challenges) gets 404 or 409 and changes nothing; forcing the workspace header without a partnership shows only your own; a partner can't see private records by list or id, can't open wellness, health, audit, backups or AI, can't raise their own permissions, and loses access when the partnership ends; every change needs the CSRF token and every read a session; script and SQL text is stored and returned as plain data; headers (CSP, nosniff, no-store) and HttpOnly, SameSite session cookies; journals sealed at rest | Done                                         |
| Database optimisation  | Every V2 query checked against the indexes. Suggestions, reports and the optimiser now read all tasks in one query (the paged list read them all again for each page), reads are shared within a request (`oncePerRequest`), and the day sentence counts instead of listing. Dashboard p50 299 → 222 ms, weekly report 119 → 71 ms, monthly 145 → 100 ms on a year of data (docs/PERFORMANCE.md). `tests/perf/profile-dashboard.ts` shows where dashboard time goes                                                                                                                                                                                                            | Done                                         |
| Responsive testing     | `responsive.spec.ts`: 18 owner pages and 6 partner pages at 390 px (phone) and 820 px (tablet), signed in, checking that nothing scrolls sideways and the phone menu opens. Found and fixed: the dashboard clock's glow made phones scroll 30 px sideways                                                                                                                                                                                                                                                                                                                                                                                                                      | Done                                         |
| Windows application    | Portable zip rebuilt with this version (fuses applied); the desktop e2e suite ran again (Electron under `xvfb-run`) and was updated for V2's welcome page                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Done (NSIS installer still built by CI only) |
| Error handling         | Web: a failing page shows a message with Try again, keeping the menus, instead of a blank app; a whole-app fallback; one automatic reload when a deploy replaced the code files. Server: foreign-key and transaction-conflict errors answer 409 and 503 with plain messages                                                                                                                                                                                                                                                                                                                                                                                                    | Done                                         |
| Deployment preparation | `npm run preflight`: checks settings (production mode, secure cookies, keys, HTTPS `APP_URL`, email, sign-up, the built web app) and the database (reachable, every migration applied, the owner) and exits non-zero on a failure. V2 settings and the upgrade steps in docs/DEPLOYMENT.md                                                                                                                                                                                                                                                                                                                                                                                     | Done                                         |
| Documentation          | SECURITY (V2 section), DEPLOYMENT, PERFORMANCE, DATABASE (V2 tables), DESKTOP, API and this file                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Done                                         |

### Test results (session 16, MariaDB 10.11)

| Suite                           | Result                                                                                                                                          |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck`             | Pass                                                                                                                                            |
| `eslint .`                      | Pass (0 errors; 19 warnings, all from before V2)                                                                                                |
| `prettier --check .`            | Pass                                                                                                                                            |
| Unit                            | **245 / 245** (new: `error-handler`)                                                                                                            |
| Integration (server + database) | **226 / 226** (34 files; new: `security-v2`, `preflight`)                                                                                       |
| Browser (Playwright, Chrome)    | **60 / 60**: every suite, including the Windows app (Electron under `xvfb-run`), the Claude edition and the new `responsive` (phone and tablet) |

### Known limitations

1. The Windows installer (NSIS) is still built by CI only; the portable zip was built here.
2. Responsive checks cover sideways overflow and the menu; they don't compare screenshots.
3. The preflight script reads the `_prisma_migrations` table that `npm run db:deploy` writes;
   a database built another way reports its migrations as missing.

---

## V2 Phase 5: Intelligence

| Area                  | Item                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Status |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Schedule optimisation | `optimizeDay()` (shared, rule-based): moves the later or less important of two overlapping items to the nearest free time of the same length, gives tasks due that day a free half hour (most important first), and points out an overfull day or four hours without a break. `GET /schedules/optimize`; "Better day" on the Schedule page applies one suggestion at a time, only when asked. A partner sees only what's shared with them and applies a move only with "Reschedule" | Done   |
| Nutrition assistance  | `suggestMeals()` (shared): breakfast, lunch and dinner from the person's own recipes, suited to each meal, using stock and food about to expire, not repeated within three days, close to their own calorie and protein targets, labelled estimate or label. `GET /meal-plans/suggest`; "Suggest meals" in the meal planner, for one or both                                                                                                                                        | Done   |
| Daily summaries       | `daySummaryText()`: the specification's "You have five activities scheduled today. You have completed one task, and your next activity starts at 10 AM." On the dashboard ("Your day", with the optimiser's offer) and in the quick answer "What's on today?"                                                                                                                                                                                                                       | Done   |
| Smart recommendations | New: overlaps today that can be fixed, exercise behind the weekly goal (only for people using Wellness), water late in the day, an unsettled shared balance                                                                                                                                                                                                                                                                                                                         | Done   |
| AI assistant          | New tools: `suggest_schedule`, `suggest_meals`, `get_shared` (shared expenses, chores and whose turn, tasks between you, challenges) and `get_wellness` (only with the health-data consent). New proposals `propose_move` and `propose_meal_plan`, confirmed in the app like the others. New quick answer without AI: "How can today go better?"                                                                                                                                    | Done   |
| Dashboard             | Widgets can be resized (small, medium, full width) as well as hidden and reordered. New widgets: Your day, Partner activity, Shared expenses, Wellness this week                                                                                                                                                                                                                                                                                                                    | Done   |

### Test results (session 15, MariaDB 10.11)

| Suite                           | Result                                        |
| ------------------------------- | --------------------------------------------- |
| `npm run typecheck`             | Pass                                          |
| `eslint .`                      | Pass (0 errors; 19 warnings, all from before) |
| `prettier --check .`            | Pass                                          |
| Unit                            | **243 / 243** (new: `intelligence-v2`)        |
| Integration (server + database) | **219 / 219** (new: `intelligence-v2`)        |
| Browser (Playwright, Chrome)    | **34 / 34** (new: `intelligence-v2`)          |

### Known limitations

1. The optimiser looks at one day and plans within 7 AM to 10 PM. It moves items within the same day only, and doesn't split or shorten them.
2. A suggested task time sets the task's due time; it doesn't add a calendar block.
3. Meal suggestions use recipes with a category that suits the meal; recipes in "Other" are never suggested.
4. In the owner's workspace a partner still can't use the AI assistant (it reads only its owner's records); the Command Center's command box helps there, within the partner's permissions. The "Use the AI assistant" permission says so.
5. The Claude edition has the new quick answer, but not the optimiser panel, meal suggestions or the new dashboard widgets.

---

## V2 Phase 4: Personal management

| Area            | Item                                                                                                                                                                                                                                                                                                                                                                                                                                      | Status                                |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Database        | Migration `20261219200000_v2_personal`: `transactions.visibility` and `shared_expense_id`, `shared_expenses`, `expense_settlements`, `meal_plans.for_whom`, `meal_portions`, `food_logs.corrected_at`, `exercise_logs`, `wellness_checkins` (journal sealed with AES-256-GCM), `wellness_goals`; notification types `WELLNESS_REMINDER` and `SHARED_EXPENSE`; rollback script                                                             | Done (hand-written, see limitation 5) |
| Private money   | Every transaction is PRIVATE or SHARED. Private ones never reach a partner, even one allowed to manage finances: not in lists, totals, the summary, budgets, by id or in CSV exports. What a partner records in the owner's books is shared; only the owner changes visibility. Partners who could already see the owner's transactions keep seeing the existing ones (the migration marks them shared)                                   | Done                                  |
| Shared expenses | A ledger the pair shares (`/shared-expenses`, reachable from either space): who paid, five ways to split (equal, percentage, exact, only the payer, only the other), the running balance, settling up, monthly totals and categories. Each person's own books stay separate: a share goes into someone's expenses only when they add it themselves. New permission `expenses.share` (on for Partner and Household helper, off for Viewer) | Done                                  |
| Shared meals    | A planned meal is for the owner, the partner or both. Each eater confirms their own portion; its nutrition goes to their own record against their own targets. The planner shows each person their own planned intake only. Undo is per person; meal reminders go to each eater who hasn't eaten                                                                                                                                          | Done                                  |
| Nutrition       | Label, estimate or "corrected by you" on each logged food; hand corrections (new totals, or new servings that rescale)                                                                                                                                                                                                                                                                                                                    | Done                                  |
| Wellness        | New module: exercise (activity, minutes, intensity), water, a daily check-in (mood, energy, stress) with an optional private journal, weekly goals, the week's statistics with sleep and water, general insights (never a diagnosis) and a check-in reminder. Personal only: a partner in someone's workspace can't open it                                                                                                               | Done                                  |
| Notifications   | Shared expense added or removed, payments; wellness check-in reminder. Challenge notices now respect the other person's preferences too (Phase 3 sent them regardless)                                                                                                                                                                                                                                                                    | Done                                  |
| Together feed   | Shared expenses and payments appear for both                                                                                                                                                                                                                                                                                                                                                                                              | Done                                  |
| Web             | Wellness page, Shared expenses page, "Who can see it" on transactions, "Who it's for" and per-person "I ate this" in the meal planner, nutrition corrections                                                                                                                                                                                                                                                                              | Done                                  |

### Test results (session 14, MariaDB 10.11)

| Suite                           | Result                                                                |
| ------------------------------- | --------------------------------------------------------------------- |
| `npm run typecheck`             | Pass                                                                  |
| `eslint .`                      | Pass (0 errors; 19 warnings, all from before)                         |
| `prettier --check .`            | Pass                                                                  |
| Unit                            | **232 / 232**                                                         |
| Integration (server + database) | **213 / 213** (31 files; new: `personal-money`, `personal-wellbeing`) |
| Browser (Playwright, Chrome)    | **33 / 33** (new: `personal`, two people end to end)                  |

### Known limitations

1. Editing a shared expense's amount or split is refused once someone has added their share to their own expenses; delete it and add it again. Deleting it leaves those personal entries in place (they are the person's own records).
2. Budgets, bills and savings goals are still all-or-nothing for a partner with "Manage finances": per-record visibility covers transactions only. A partner's budget view counts only the transactions they can see.
3. Wellness insights look at one week at a time and only describe what was logged. They are not medical advice and say so.
4. The Claude edition (single person) has no wellness page, no shared expenses and no food corrections.
5. The migration was written by hand and tested on MariaDB 10.11; run `npm run db:check` once on your machine. The Windows app's e2e suite wasn't re-run.

---

## V2 Phase 3: Core life management

_Session 13, 19 December 2026._ Phase 3 of the V2 roadmap: scheduler, task manager,
notifications, habits and goals. Most of these existed from V1; this phase fills the gaps the V2
specification lists.

| V2 spec             | Item                                                                                                                                                                                               | Status |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Part 4 scheduler    | **Agenda view** (two weeks, empty days folded); **schedule history** (who changed what, old → new); comments in the event dialog                                                                   | Done   |
| Part 4 conflicts    | Detect, display and require approval (V1), plus **free times suggested** with every overlap (one click saves at that time) and the **affected person notified**                                    | Done   |
| Part 5 tasks        | **Repeating tasks** (next one on completion, reminder moved, missed days skipped, "N times" and end dates), **task comments**, **task history**                                                    | Done   |
| Part 5 household    | **Shared household checklist**: the spec's six examples one click away; who does a chore (either, one of you, take turns), whose turn it is, who did it                                            | Done   |
| Part 9 habits       | Habits **measured in amounts** (minutes, pages…) with a daily target and partial days; reading, study and learning areas; **trackers**; 30-day **completion %**                                    | Done   |
| Part 9 achievements | **Personal achievements** (first check-in, 7/30/100-day streaks, 100 check-ins, goal reached, 50 tasks, 500 pages read, 1,000 study minutes, challenge complete)                                   | Done   |
| Part 9 challenges   | **Shared challenges** between partners, from the spec's examples or your own, each person checking in, progress side by side, on the Together page and in the feed                                 | Done   |
| Part 12 notices     | **Habit reminders** at a habit's time, **meal reminders** before planned meals, **invitation** notices with accept/decline in the app, overlap, achievement and challenge notices; each switchable | Done   |

Daily summaries, browser and desktop notifications, and overdue notices already existed (morning
briefing and evening review in Automations; Phases 6 and 7) and are unchanged.

### Test results (session 13, MariaDB 10.11)

| Suite                                                                                                                                                        | Result                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| Typecheck (all workspaces and tests), lint (no errors), Prettier                                                                                             | Pass                                             |
| Unit, including the new `core-life.test.ts` (series dates, turns, 30-day completion, validation)                                                             | **222 / 222 passed**                             |
| Integration, including the new `core-life-tasks`, `core-life-household` and `core-life-habits` tests (16 tests)                                              | **207 / 207 passed**                             |
| End-to-end (Chrome): every server suite, offline, partner, accounts, together, the new `core-life` suite (two people, every Phase 3 feature), Claude edition | **51 / 51 passed** (desktop/Electron not re-run) |

Bugs found and fixed while testing: a comment on a private task or event notified the partner
(from Phase 2); a reminder sent to the partner for their turn followed the owner's notification
choices instead of their own; a challenge day showed in the activity feed for every amount
logged on the way to the target; a browser test of "forgot password" typed into the sign-in page
before the next page had opened.

### Known limitations

1. **Repeating tasks** offer every day, weekdays, weekly, every two weeks and monthly in the form;
   other rules (every 3 days, N times, an end date) work through the API and show as "custom".
2. **Free times** are suggested for one-off changes on the day of the first clash (or the next);
   a repeating series is checked again after you pick one.
3. **History** starts with this update: changes made before it aren't in it. What the AI
   assistant creates after you confirm it appears in the Activity history, not yet in the
   record's own history.
4. **Meal reminders** use fixed usual meal times (07:30, 12:00, 15:30, 18:30); they can be
   switched off, not moved.
5. A partner sees achievements of their own only; achievements aren't shared.
6. Measured habits, reminders, achievements, history, comments and challenges need the
   self-hosted edition; the Claude edition hides them (the agenda view and checklist work there).
7. The migration `20261219140000_v2_core_life` was written by hand and tested on MariaDB 10.11;
   run `npm run db:check` once on your machine. The Windows (Electron) e2e suite wasn't re-run.

---

## V2 Phase 2: Collaboration

_Session 12, 19 December 2026._ Phase 2 of the V2 roadmap: roles and permissions, the shared
workspace, the partner dashboard, a shared calendar and activity history.

| V2 spec               | Item                                                                                                                                                                                | Status |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Part 3 roles          | Presets (Partner, Viewer, Household helper) and a **custom role** with its own name; any switch change makes the role custom; the partner's role shows on both sides                | Done   |
| Part 3 permissions    | New module permissions: meals, groceries, nutrition, household, habits and goals, sleep, analytics; finance now covers budgets, bills and savings; AI access locked                 | Done   |
| Parts 4, 10 privacy   | **Private or shared** schedules and tasks, enforced on the server for reading, changing, deleting, linking, notifying, the Command Center and the Together page                     | Done   |
| Part 11 workspace     | Partner works in the owner's meals, recipes, groceries, pantry, nutrition, chores, habits, goals, sleep, budgets, bills, savings and reports with permission; menu shows only those | Done   |
| Part 11 center        | **Together** page: connection card with role, today's and open-task counts, **free together** times with "Plan", **shared calendar** week, filters, distinct indicators             | Done   |
| Part 11 timeline      | Unified timeline of personal, partner, shared and household items, with links into the right space                                                                                  | Done   |
| Part 11 activity feed | "Bea added “Dinner” to your schedule", "finished the grocery shopping", role and permission changes, joining and leaving; private records never appear                              | Done   |
| Part 11 disconnect    | Leaving or removing access keeps everyone's records (Phase 1), now also tested with private records                                                                                 | Done   |

**How it works.** Every schedule and task has a visibility. A partner in the owner's workspace
only ever reaches `SHARED` records (a filter in every query, so a private record answers "not
found" by id); what she adds there is always shared. In her own life, a partner's records start
private, and everything she had before joining becomes private when she joins. The Together page
looks at the partnership from the signed-in person's side: their own records, the other
person's shared ones, and the owner's chores, within the partner's permissions. Free time
counts only what the viewer can see, so the other person's private plans stay private. The
activity feed is built from the audit log, which now records whose records an action touched.

### Test results (session 12, MariaDB 10.11)

| Suite                                                                                                                            | Result                                           |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Typecheck (all workspaces and tests), lint (no errors), Prettier                                                                 | Pass                                             |
| Unit                                                                                                                             | **217 / 217 passed**                             |
| Integration, including the new `collaboration-v2.test.ts` (5 tests) and `together.test.ts` (6 tests)                             | **191 / 191 passed**                             |
| End-to-end (Chrome): every server suite, offline, partner, accounts, the new `together` suite (two browsers), the Claude edition | **50 / 50 passed** (desktop/Electron not re-run) |

Bugs found and fixed while testing: someone who joined as a partner had their older plans shown
to the other person (records made before joining now become private); a partner allowed into
groceries or meals could reach Finance or Nutrition through "record the spending", "log
nutrition" or "grocery list from the meal plan" (each now needs that module's permission too);
joining and leaving were filed under the partner's history instead of the workspace's.

### Known limitations

1. **Visibility is on schedules and tasks.** Kitchen, household, habits, sleep and money records
   have no per-record setting yet: the module permission decides (all of the owner's records in
   that module, or none). Per-record visibility there comes with shared expenses in Phase 4.
2. **Free together** looks at timed schedule items only (tasks and all-day items don't block
   time), between 08:00 and 22:00 Manila time.
3. Each person's own changes in their **own** space reach the other's open Together page on the
   next refresh (every minute, or when the page is focused); changes in the shared workspace are
   live as before.
4. Activity from before this update isn't in the feed (older audit entries don't say whose
   records they touched); the Activity history in Settings still lists it.
5. The migration `20261219080000_v2_collaboration` was written by hand and tested on MariaDB
   10.11; run `npm run db:check` once on your machine. The Windows (Electron) e2e suite wasn't
   re-run.

---

## V2 Phase 1: Foundation (accounts, Solo and Partner mode)

_Session 11, 19 December 2026._ The V2 specification turns the one-owner app into one where
anyone can have an account and two independent accounts can connect. Phase 1 of its roadmap:

| V2 spec             | Item                                                                                                                                                                     | Status |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| Part 2 pages        | Welcome, Create account, Sign in (email or username), Forgot password, Reset password, Email verification, Setup wizard, Invitation page (new or existing account)       | Done   |
| Part 2 fields       | Full name, username (unique, rules, reserved names), email, password and confirmation, profile photo (wizard and Settings), optional date of birth, time zone, currency  | Done   |
| Part 2 Solo mode    | Private workspace for every account; a partner can be invited later                                                                                                      | Done   |
| Part 2 Partner mode | Shared workspace, invitation by single-use link or email, partner registers independently or uses an existing account, connected only on acceptance; works while waiting | Done   |
| Part 2 rules        | One active partnership per person (both directions); invitations expire, can be cancelled, replaced and revoked; partner can leave; access removal ends sessions         | Done   |
| Part 3 (existing)   | Granular permissions, owner grants and revokes, server enforcement, audit log, live updates: unchanged and still tested                                                  | Done   |
| Part 16             | Workspace isolation across accounts (tested by id manipulation), admin-only whole-server backups, hashed one-use tokens, no account enumeration on reset                 | Done   |
| Stack               | Runs on MariaDB (XAMPP): every migration and integration test passed on MariaDB 10.11; [docs/XAMPP.md](docs/XAMPP.md)                                                    | Done   |

**How it works.** Every account has its own life (the personal space) and owns its records as
before. Someone who accepts a partner invitation can switch (a switcher at the top of the menu)
to the other person's workspace, where they are the partner with the permissions they were
given; every request says which space it is for (`x-sls-space`), and the server checks it each
time. Nothing about the existing partner features changed inside a workspace.

### Test results (session 11, MariaDB 10.11)

| Suite                                                                                                                                           | Result                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Typecheck (all workspaces and tests), lint                                                                                                      | Pass                                             |
| Unit                                                                                                                                            | **217 / 217 passed**                             |
| Integration, including the new `accounts-v2.test.ts` (14 tests)                                                                                 | **180 / 180 passed**                             |
| End-to-end (Chrome): every server suite, the partner suite, the new `accounts` suite (two independent accounts in Partner mode), Claude edition | **48 / 48 passed** (desktop/Electron not re-run) |

Bugs found and fixed while testing: a just-finished setup wizard could reopen after a reload
(the offline copy of the session was a moment old); profile photos were blocked by the app's
own Content Security Policy; switching into the partner's workspace right after joining could
bounce back to the personal space.

### Known limitations

1. **Time zone and currency** are chosen at sign-up but only Manila time and pesos are offered:
   the app's calculations are Manila-based throughout, and other zones need a later phase.
2. **Email needs SMTP.** Without `SMTP_URL`, links go to the server log and the app says so;
   invitations can always be shared as links.
3. **Shared vs private records**: done in V2 Phase 2 for schedules and tasks (see above); shared
   expenses come in Phase 4.
4. The migration `20261219010000_v2_accounts` was written by hand (the Prisma engine can't be
   downloaded here); it was applied and tested on MariaDB 10.11, not checked with `prisma migrate
diff`. Run `npm run db:check` once on your machine.
5. The Windows app (Electron) e2e suite wasn't re-run this session.

### V2 roadmap

| Phase | Name                 | Status                                                                                                                            |
| ----- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Foundation           | **Done, tested**                                                                                                                  |
| 2     | Collaboration        | **Done, tested**: private/shared visibility, roles incl. custom, Together page, shared calendar, unified timeline, feed           |
| 3     | Core life management | **Done, tested**: agenda, free times, repeating tasks, comments and history, household turns, measured habits, challenges         |
| 4     | Personal management  | **Done, tested**: private money, shared expenses and settling up, shared meals with separate nutrition, corrections, wellness     |
| 5     | Intelligence         | **Done, tested**: schedule optimiser, meal suggestions, daily summary, new recommendations and assistant tools, resizable widgets |
| 6     | Production           | **Done, tested**: security suite, faster queries, responsive checks, Windows rebuild, error handling, preflight, docs             |

---

## Phases 7 and 8: Windows app, offline, backups, review, deployment (session 10)

Guides: [DESKTOP.md](docs/DESKTOP.md), [BACKUP.md](docs/BACKUP.md),
[DEPLOYMENT.md](docs/DEPLOYMENT.md), [PERFORMANCE.md](docs/PERFORMANCE.md),
[SECURITY_REVIEW.md](docs/SECURITY_REVIEW.md).

### Delivered

| Spec                      | Item                                                                                                                                                                                                                                                                                                         | Status                          |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------- |
| §24 Windows app           | Electron 45 shell (`apps/desktop`) that loads the owner's server, so web and desktop share every feature and the API; first-run server screen with a live check; offline page; tray with close-to-tray; menu; branding and icon                                                                              | Done                            |
| §24 Security              | Context isolation, sandbox, no Node in the page, a four-call preload bridge, sender-checked IPC, navigation, `window.open`, request and permission lockdown, fallback CSP, separate partition, Electron fuses (no run-as-node, no `NODE_OPTIONS`, no inspector, asar only with integrity, cookie encryption) | Done                            |
| §24 Notifications         | Reminders shown as Windows notifications through the bridge; clicking opens the related page                                                                                                                                                                                                                 | Done                            |
| §24 Installer and updates | electron-builder NSIS installer and portable zip, x64; `electron-updater` from a generic feed when one is configured; GitHub Actions workflow builds on Windows                                                                                                                                              | Done (installer not built here) |
| §24 Offline and sync      | Service worker for the app's files (never `/api/`); last data kept on the device for 7 days, cleared on sign-out; an outbox for new tasks, completing and reopening tasks and new transactions, sent in order when back online with an `Idempotency-Key`; server-side idempotency (`idempotency_keys`)       | Done                            |
| §25, §26 Backups          | AES-256-GCM encrypted backups; downloads with a passphrase (scrypt); automatic daily (without health and sleep) and weekly (with them only by consent) backups, checked after writing, kept 7 and 5; download, re-check, restore from a stored backup                                                        | Done                            |
| §26 Restore               | Check first (integrity, database structure, real column names, health key), typed `REPLACE`, one transaction with every link checked, everyone signed out, audit log                                                                                                                                         | Done                            |
| §25 Export and deletion   | CSV exports (Finance, Health), and "delete all data" back to first-run setup, optionally with the server's backups                                                                                                                                                                                           | Done                            |
| §26 Recovery docs         | [docs/BACKUP.md](docs/BACKUP.md): kinds, restore, recovery after losing the server, file format                                                                                                                                                                                                              | Done                            |
| Phase 8 Security review   | Dependency audit (server: 0 vulnerabilities after fixes; Electron upgraded), code search for risky patterns, backup column check, container settings, checklist and remaining risks                                                                                                                          | Done                            |
| Phase 8 Performance       | Measurement script; repeating schedules expanded from near the range (Dashboard 233 → 134 ms, month view 59 → 25 ms); the Command Center expands once (211 → 40 ms); gzip (main script 486 → 151 KB)                                                                                                         | Done                            |
| Phase 8 Deployment        | Multi-stage `Dockerfile` (non-root, health check, migrations on start), `docker-compose.prod.yml` (MySQL, app, Caddy HTTPS), `docker-compose.small.yml` for 1 GB machines, `.env.production.example`, and a free-hosting guide (Oracle Cloud Always Free)                                                    | Done                            |
| Claude edition            | Backup page explains it isn't available there and links to the CSV exports                                                                                                                                                                                                                                   | Done, republished               |

### Test results (session 10)

| Suite                                                                                                                                                                                                                                                                          | Result                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `npm run typecheck` (every workspace, the desktop app and the tests), `npm run lint` (0 errors), `prettier --check`                                                                                                                                                            | Pass                                                                                        |
| Unit (`tests/unit`, 18 files)                                                                                                                                                                                                                                                  | **217 / 217 passed**                                                                        |
| Integration (`tests/integration`, 23 files, real MySQL)                                                                                                                                                                                                                        | **166 / 166 passed**                                                                        |
| End-to-end: owner journey (7, now with a backup download, check and restore), daily management (6), finance (5), kitchen and home (6), wellbeing (2), intelligence (1), offline (1), Windows app (3, real Electron under Xvfb), partner (1, two browsers), Claude edition (17) | **49 / 49 passed**                                                                          |
| Production build from a production-only install (`npm ci --omit=dev` for the server), fresh database built from the migrations, with the compose file's settings                                                                                                               | Health OK, web app and deep links served, setup token enforced, first automatic backup made |
| `npm audit --omit=dev`                                                                                                                                                                                                                                                         | 0 vulnerabilities                                                                           |
| Windows portable zip (electron-builder on Linux)                                                                                                                                                                                                                               | Built; fuses and product name checked in the executable                                     |

New coverage: wrong passphrases, changed bytes, a forged header, a forged column list, another
database structure, another health key, preview then restore with sessions ended, automatic
backups with consent and retention, download and re-check of stored backups, delete all data;
idempotent replays, body mismatch and in-progress keys; the outbox's ordering and stop rules; the
desktop URL, navigation, `window.open` and permission rules; and, in real Electron, first run,
lockdown and the offline page; and, in Chrome, offline start-up from the cache with two changes
queued and sent once.

Bugs found and fixed in session 10: the saved offline data could show stale pages after sign-in
(now refreshed on restore); a restore trusted column names from the file (now checked against the
table); copying the development `.env` into the production container would have bound the server
to `127.0.0.1` and turned off secure cookies (the compose file now sets these); two e2e
assertions could match a toast as well as the list; one reminder test failed when run just after
midnight, when a task turning overdue lit the badge first.

### Known limitations

1. **The NSIS installer was not built in this environment.** Wine crashed here, so only the
   portable zip was built. The `Windows app` GitHub Actions workflow builds the installer on
   Windows; `npm run dist:win -w @sls/desktop` does the same on a Windows PC.
2. **The builds are not code-signed**, so Windows SmartScreen warns on first run.
3. **Docker images were not run as containers here**: Docker Hub can't be reached from the build
   environment. The compose files were validated with `docker compose config`, and the image's
   install and start steps were reproduced and run outside Docker.
4. **Offline changes cover the most common actions only**: adding a task, completing or reopening
   one, and adding income or an expense. Other changes need a connection and say so.
5. **Automatic backups live on the same machine.** Download backups elsewhere regularly.
6. **`HEALTH_DATA_KEY` can't be rotated** yet.
7. **Build-tool advisories**: 14 remain in electron-builder's and electron-updater's dependencies
   (see the security review); the server ships with none.
8. **The recommended free host can stop an idle machine** (Oracle's rule); data is kept, but the
   app is down until restarted.
9. The Claude edition has no backups or offline mode; its data lives in Claude's storage.
10. Performance numbers come from one sandbox machine with generated data.

### Decisions worth knowing

- The desktop app is a window onto the owner's server rather than a second copy of the app with
  its own database: one codebase, one API, no data to merge, and the server keeps enforcing
  every permission.
- Offline sync queues specific changes with idempotency keys instead of replaying arbitrary
  requests, so nothing is applied twice and conflicts can't silently overwrite data.
- Daily backups leave out health and sleep records; weekly backups include them only after the
  owner agrees, and the agreement is stored with its date.
- The free-hosting recommendation is a small always-on VM, because reminders, automations, live
  updates and backups need a process that never sleeps.

---

## Phase 1: Foundation

### Delivered

| Area          | Item                                                                                                                                                                                                                                                                                                                                                                     | Status                                              |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| Repository    | npm-workspaces monorepo in the specified layout; TypeScript 6 strict; ESLint 10; Prettier                                                                                                                                                                                                                                                                                | Done                                                |
| Database      | MySQL 8 + Prisma 7 (MariaDB adapter); tables `users`, `user_settings`, `sessions`, `audit_logs`; UTC storage; UUIDv7 keys                                                                                                                                                                                                                                                | Done (see limitation 1)                             |
| Backend       | Express 5 API at `/api/v1`, Zod-validated config and requests, central error handling, request ids, pino logging with redaction, graceful shutdown                                                                                                                                                                                                                       | Done                                                |
| Auth          | First-owner setup that closes registration, optional setup token, login and logout, `me`, password change, device list and sign-out, CLI password reset                                                                                                                                                                                                                  | Done                                                |
| Security      | Argon2id; hashed server-side sessions with idle and absolute expiry; signed session-bound CSRF; lockout; rate limits; Helmet CSP/HSTS; audit log                                                                                                                                                                                                                         | Done                                                |
| Settings API  | Profile, dashboard layout (get, save, reset), paginated audit log                                                                                                                                                                                                                                                                                                        | Done                                                |
| Dashboard API | Widget registry; only visible widgets computed; account-security widget from real records; later-phase widgets report `not_implemented`                                                                                                                                                                                                                                  | Done                                                |
| Design system | `@sls/ui`: palette tokens, Tailwind v4 theme, glass panels, Sora and Instrument Sans, shadcn/ui-style Button, Card, Input, Field, Label, Switch, Badge, Alert, Sheet, Separator, Skeleton, Spinner, Toaster                                                                                                                                                              | Done                                                |
| Web app       | Setup and sign-in, guarded routes with return-to-page, responsive shell (sidebar, mobile drawer), 22-module navigation, dashboard (Manila clock, day track, live widgets, "On the way" tiles, customize with drag-and-drop and keyboard reordering), Settings (profile, password, devices, activity, region), honest module placeholders, 404, server-unavailable screen | Done                                                |
| Jobs          | Hourly expired-session purge                                                                                                                                                                                                                                                                                                                                             | Done (replaced by the automation engine in Phase 6) |
| Docs          | README, ARCHITECTURE, API, DATABASE, SECURITY, this file, `.env.example`                                                                                                                                                                                                                                                                                                 | Done                                                |

### Test results (session 1)

All run in the build environment against real MySQL 8.0.46 and Chrome:

| Suite                                                                               | Result                  |
| ----------------------------------------------------------------------------------- | ----------------------- |
| `npm run typecheck` (all workspaces + tests)                                        | Pass                    |
| `npm run lint`                                                                      | Pass (0 problems)       |
| `prettier --check`                                                                  | Pass                    |
| Unit (`tests/unit`, 5 files)                                                        | **57 / 57 passed**      |
| Integration (`tests/integration`, 6 files, real MySQL, process in `TZ=Asia/Manila`) | **45 / 45 passed**      |
| End-to-end (`tests/e2e`, Playwright, browser in Los Angeles and Tokyo time zones)   | **7 / 7 passed**        |
| `npm run build` (web + server bundles) and `node dist/index.js` smoke test          | Pass                    |
| `npm run dev` (API + Vite proxy) smoke test                                         | Pass                    |
| `npm run owner:reset-password` in a pseudo-terminal                                 | Pass (input not echoed) |

What the tests cover: config validation; Argon2id parameters and rehash; CSRF signing, tampering and
session binding; session idle and absolute expiry; Manila time formatting across midnight and year
boundaries; layout normalisation; every validation schema; setup (validation, normalisation, single
owner under concurrent requests, setup token); login (generic errors, lockout, lock expiry, session
fixation, hashed tokens); logout; password change revoking other sessions; device sign-out with
owner scoping; dashboard data from real records; layout persistence; audit pagination; UTC storage
(including database defaults); cascades; rate limiting; security headers; JSON 404/400/413 errors.
In the browser: first-run setup, Manila time in a foreign time zone, closed registration, layout
reorder with the keyboard and screen-reader announcements, hide/show and reset, placeholders,
profile, password change, sign-out, return-to-page after sign-in, and mobile navigation.

Bugs found and fixed by the e2e suite in session 1: the drag-and-drop "picked up" announcement was
being overwritten for screen-reader users; the security activity list didn't refresh after a profile
change; signing in after a redirect went to the dashboard instead of the requested page.

### Known limitations

1. **Initial migration written by hand.** The build environment's network policy blocked Prisma's
   engine download host (`binaries.prisma.sh`), so `prisma migrate dev` could not run there. The SQL
   in `database/migrations/20261214060000_init_foundation` follows Prisma's MySQL output format and is
   proven against MySQL 8 by the test suites, but Prisma's own drift check has not been run.
   **Next session, first step:** `npm run db:deploy && npm run db:check` on a development database.
   It must report no difference (see docs/DATABASE.md). CI runs the same check.
2. `docker-compose.yml` and `.github/workflows/ci.yml` are provided but **have not been run** (no
   Docker daemon or GitHub runner in the build environment).
3. E2E tests ran with the system Google Chrome. Elsewhere, run `npx playwright install chromium` first.
4. The rate limiter keeps counts in memory: fine for one server process, not for several.
5. The email address can't be changed from the UI yet, and password reset is CLI-only (by design,
   because there is no email service).
6. The lockout response reveals that an email belongs to the owner (a documented trade-off in docs/SECURITY.md).
7. Session cookies rely on a single origin (Express serving the SPA, or the Vite proxy). The Electron
   app (Phase 7) does this by loading the UI from the server's own address.
8. The UI is English only. Time zone and currency are fixed to Asia/Manila and PHP, as specified.

### Decisions worth knowing

- Prisma 7 requires a driver adapter; `@prisma/adapter-mariadb` is Prisma's documented adapter for
  MySQL. Every connection is pinned to UTC with `SET time_zone = '+00:00'`.
- TypeScript is pinned to 6.0 because `typescript-eslint` doesn't support 7.x yet.
- Extra Phase 1 endpoints beyond the specification's auth list: `setup-status`, `setup`, `csrf`,
  `change-password`, `sessions`, `/settings/*`, `/audit-logs`, `/system/health`. All are documented in
  docs/API.md.
- Health-related placeholders contain no medical content. The Health Checker AI safety rules are
  Phase 5 work.

---

## Phase 2: Daily Management

### Delivered

| Area           | Item                                                                                                                                                                                                                                                             | Status                            |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Database       | `task_categories`, `schedules`, `schedule_exceptions`, `routine_steps`, `routine_step_logs`, `tasks`, `notifications`, `scheduled_jobs`; `user_settings.week_starts_on`                                                                                          | Done (see limitation 1)           |
| Recurrence     | Shared engine: daily, weekly on chosen weekdays, monthly; interval, end date or count; wall-clock anchored in Manila; expanded on read; moved and cancelled occurrences                                                                                          | Done                              |
| Schedules API  | List occurrences by range, create, read, edit series, delete, move or delete one occurrence, routine step check-offs                                                                                                                                             | Done                              |
| Rules          | Overlap warnings that need confirmation (`409 SCHEDULE_CONFLICT`), never silent changes; duplicate repeating series refused (`409 DUPLICATE_SCHEDULE`, unique key); overdue detection                                                                            | Done                              |
| Tasks API      | Create, list (open, completed, all), edit, complete, reopen, delete; categories; priorities; due date and optional time; reminders                                                                                                                               | Done                              |
| Notifications  | Reminders job (lease lock, cursor, retries, 24 h catch-up) creating deduplicated event, routine, task and overdue notifications; list, unread count, mark read, mark all read                                                                                    | Done                              |
| Dashboard      | Day track draws today's items; live `schedule-today`, `tasks-progress`, `weekly-productivity` widgets from real records                                                                                                                                          | Done                              |
| Web app        | Daily Schedule (day, week, month; drag and drop; conflict dialog; event and routine editor; occurrence details with "Reschedule this one"), Routines tab with checklists, Tasks page, Notifications page with unread badge and in-app alerts, week-start setting | Done                              |
| Claude edition | The same app built to run in Claude: in-page port of the Phase 2 services, private per-user storage, live sync between devices, reminders while open, desktop install button; published as an artifact                                                           | Done (see docs/CLAUDE_EDITION.md) |

### Test results (session 2)

Run in the build environment against real MySQL 8.0.46 and Chrome:

| Suite                                                                             | Result                                   |
| --------------------------------------------------------------------------------- | ---------------------------------------- |
| `npm run typecheck` (all workspaces + tests)                                      | Pass                                     |
| `npm run lint`                                                                    | Pass (0 problems)                        |
| `prettier --check`                                                                | Pass                                     |
| Unit (`tests/unit`, 8 files)                                                      | **112 / 112 passed**                     |
| Integration (`tests/integration`, 9 files, real MySQL, `TZ=Asia/Manila`)          | **80 / 80 passed**                       |
| End-to-end: owner journey (7), daily management (6), Claude edition (6)           | **19 / 19 passed**                       |
| `npm run build` (web main chunk 439.6 KB, no size warning) and the Claude build   | Pass                                     |
| Published Claude artifact opened in Claude's artifact viewer with storage granted | Loads, connects, shows real (empty) data |

New coverage: recurrence expansion (intervals, weekdays, month ends, until and count, exceptions,
long-running series); overlap and conflict detection; duplicate signatures; overdue rules; every Phase 2
endpoint including owner scoping, partial edits, moves, cancellations, step check-offs and 409s;
the job runner's lock, retry and recovery; reminder deduplication; the three dashboard widgets. In
the browser: tasks, conflicts, drag to reschedule, routines, duplicates, reminders with the unread
badge, and the week-start preference. For the Claude edition: the store's write gate, rollback and
sync; the ported services; and the same flows in the browser against localStorage.

Bugs found and fixed in session 2: a partial edit of an all-day event reset it to a timed event
(the PATCH schema applied create defaults; regression test added); invalid dates such as 30
February crashed a cross-field check; a nested confirmation dialog opened under its parent; the week
view briefly drew a Monday week before a Sunday-start setting loaded; the routine form had two
controls labelled "Ends" (the second is now "Stop repeating").

### Known limitations

1. **The second migration is also hand-written** (`20261214080000_daily_management`), for the same
   reason as the first. Run `npm run db:deploy && npm run db:check` on a development database before
   anything else.
2. Tasks don't repeat. Recurring chores arrive with Household in Phase 4; repeating time blocks can
   be events or routines meanwhile.
3. Editing a series offers "only this one" or "the whole series"; "this and following" is not built.
4. Drag and drop needs a pointer. From the keyboard, open the item and choose "Reschedule this one".
5. A single occurrence can move at most 30 days; a series is checked for overlaps over the next 90
   days.
6. Browser alerts appear only while the app is open in a tab. Windows notifications came with the
   desktop app in Phase 7 (it keeps running in the tray); web push is not built.
7. After more than 24 hours of server downtime, older reminders are skipped rather than delivered late.
8. Claude edition limits (reminders only while open, last save wins across devices, no data
   transfer between editions) are listed in docs/CLAUDE_EDITION.md.

### Decisions worth knowing

- Events and routines repeat; tasks are one-off with due dates and reminders.
- Overlaps are warnings to confirm; nothing is ever moved automatically.
- Weeks start on Monday by default, with a setting for Sunday.
- Repeating series are stored once and expanded on read, so changing a series never leaves stale
  copies behind.
- The Claude edition reuses the web app and the shared rules rather than being a separate app, so
  the screens can't drift apart; its data layer must be ported for each later phase.

---

## Shared Partner Assistant System (session 9)

Spec: the "Shared Partner Assistant System" upgrade. Plan and decisions:
[docs/PARTNER_PLAN.md](docs/PARTNER_PLAN.md). API: [docs/API.md](docs/API.md#shared-partner-workspace).

### Delivered

| Area               | Item                                                                                                                                                                                                                                                                                  | Status                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Database           | Migrations `20261215130000_partner_accounts` and `20261216090000_partner_collaboration`; no table duplicated (activity log = `audit_logs`, preferences in `user_settings`, assignment = `assignee_id`). Tested rollback script `database/rollback/partner_system.sql`                 | Done (hand-written)          |
| Accounts           | One-time invitation links (hashed token, 7 days, single use), join page with her own password, separate sessions, one active partner, re-invite reactivates the same account                                                                                                          | Done                         |
| Permissions        | 16 permissions (12 on by default, finance off, 3 locked), switches in Settings → Partner; resolved per request; default-deny for every other route; checks based on what an edit really changes; deletes need `?confirm=true`                                                         | Done                         |
| Revocation         | "Remove access" ends her sessions and live connection at once; sign-in refused; her additions stay with her name                                                                                                                                                                      | Done                         |
| Shared scheduling  | Status (pending, completed, postponed, cancelled, also per occurrence), priority, assignee, "Added by / edited by" with times, on schedules and tasks; the existing day, week and month calendar, drag to move and recurrence, now permission-aware; "Discuss" from any event or task | Done                         |
| Real-time sync     | Server-Sent Events: content-free change events, refetch through the normal checks; browser notifications when the tab is in the background (opt-in per device)                                                                                                                        | Done                         |
| Command Center     | The partner's home: right now and next, needs attention (missed, overdue, reminders in 24 h), today's plan with view links, tasks with quick add, lifestyle (routines, exercise/rest/home items, 7-day consistency by category), notes; every block from records and her permissions  | Done                         |
| Planner            | Rule-based commands (move, add, mark done/postponed/cancelled, add a task, find free time) shown as a labelled suggestion with overlaps, applied only on Confirm through the checked API                                                                                              | Done (not AI, see decisions) |
| Communication      | Notes (message, suggestion, reminder, instruction, journal; important, pinned, done; suggestions accepted or declined by the owner), discussions per schedule, task, note or general, edits, reactions                                                                                | Done                         |
| Notifications      | Schedule changes, task updates, notes, messages and answers to notes for the other person; deadline 24 hours ahead for the owner; per-person preferences that reminders also respect; email stored as a preference only                                                               | Done                         |
| Activity history   | The owner's Settings → Activity history shows every shared action with who did it, filterable by person                                                                                                                                                                               | Done                         |
| Owner side         | Settings → Partner (invite, cancel, permissions, remove), "Notes & messages" in the menu, a strip on the dashboard with open notes and waiting suggestions                                                                                                                            | Done                         |
| Finance (optional) | With "Manage financial transactions" the partner can view and record income and expenses; budgets, bills and savings stay the owner's                                                                                                                                                 | Done                         |
| Claude edition     | Keeps the new schedule fields and status control; says that sharing needs the self-hosted version                                                                                                                                                                                     | Done, republished            |

### Test results (session 9)

| Suite                                                                                                                                                                   | Result               |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `npm run typecheck`, `npm run lint` (0 errors), `prettier --check`                                                                                                      | Pass                 |
| Unit (`tests/unit`, 16 files)                                                                                                                                           | **208 / 208 passed** |
| Integration (`tests/integration`, 21 files, real MySQL)                                                                                                                 | **158 / 158 passed** |
| End-to-end: owner journey (7), daily management (6), finance (5), kitchen and home (6), wellbeing (2), intelligence (1), partner (1, two browsers), Claude edition (17) | **45 / 45 passed**   |
| Rollback: all migrations + data, rollback script, `mysqldump --no-data` compared with the pre-partner schema                                                            | Identical            |

New coverage: invitation links (hashed, single use, expiry, email in use, cancel, re-invite);
the partner's 403 on every owner-only area; each permission switched off and enforced; locked
permissions refused; confirmation for deletes; unchanged form fields not counted as changes;
notifications both ways with preferences; the live stream and its `revoked` event; notes (author
rules, suggestions only the owner answers), discussions with visibility rules and reactions; the
Command Center's grouping at a fixed time and its blocks hidden by permission; deadline notices;
finance only with its permission; the planner's parsing, matching, free-time and overlap logic;
and, in two browsers, invite → join → plan and confirm → note → notifications → reply → reaction →
permission change on screen and API → activity history → remove access → sign-in refused.

Bugs found and fixed in session 9: an edit form that sends every field back counted as
rescheduling and setting a reminder (now judged by real changes); a long index name exceeded
MySQL's limit; a relation name collided with `tasks.notes`.

### Known limitations

1. **The migrations are hand-written** like the others; run `npm run db:deploy && npm run db:check`.
2. **The planner is rule-based.** It understands short English instructions (see the examples it
   offers); anything else gets "I can't act on that one". It never acts without Confirm.
3. **Email notifications are not sent**; the choice is stored for when a mail server exists.
4. **Live updates assume one server process** (the event hub is in memory). Screens still refresh
   on focus and every minute in the Command Center.
5. **One partner per owner**, as specified.
6. **The Claude edition has no partner sharing**: it has one private user and no server to
   enforce permissions.
7. The Lifestyle panel shows routines and exercise, rest and household items; meals and cooking
   appear there only as scheduled activities, because the kitchen modules stay owner-only.

### Decisions worth knowing

- Records stay the owner's; the partner is always the recorded actor. Nothing is copied.
- Default-deny: a new route is closed to the partner until it is added to the shared list.
- The partner gets a rule-based planner rather than the AI assistant, which reads finance,
  reports and (with consent) sleep, none of which she may see; an AI path can later sit behind
  the same "suggestion, then confirm" card.
- Health records, sleep logs, budgets, bills and savings are never shared, whatever the switches.

---

## Phase 6: Intelligence

Plan: [docs/PHASE6_PLAN.md](docs/PHASE6_PLAN.md).

### Delivered

| Area                | Item                                                                                                                                                                                                                                                                                                                                                                                                            | Status                                                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Shared rules        | `reports.ts` (one `IntelligenceSource` interface each edition implements; report builder; AI-summary prompt and number check), `recommendations.ts`, `automation.ts` (rules, schedule arithmetic, message builders), `assistant.ts` (tools, prompt, quick answers), `cooking.ts` (stock matching, food-safety figures, prompts)                                                                                 | Done                                                            |
| Database            | Migration `20261215120000_intelligence`: `automation_rules`, `automation_logs`, `weekly_reports`, `ai_conversations`, `ai_messages`, `food_photo_analyses`; `user_settings.ai_enabled`; notification type `AUTOMATION`. Assistant text, saved reports and photo estimates are sealed with AES-256-GCM                                                                                                           | Done (hand-written, see limitation 1)                           |
| Reports & Analytics | Daily, weekly and monthly reports from records: income, expenses, categories, groceries, eating out, home and utilities, bills due and paid, savings in and out, the month's budget, tasks, events, routines and scheduled time, habits against what each asks, meals planned/eaten/skipped, calories and protein against targets, sleep (descriptive). Missing data is listed                                  | Done                                                            |
| AI summary          | Optional; written from the calculated report only; every sentence quoting a number not in the report is removed and the count shown; sleep is sent only with the Health consent. Finished weeks are saved with their summary                                                                                                                                                                                    | Done                                                            |
| Recommendations     | Rules over records, each with its basis: overdue and due-soon bills, budget used up, categories over budget or ahead of pace, overdue tasks, food to use up (with saved recipes that use it), expired and low stock, no meals planned, sleep below the owner's own goal, varying bedtimes, a streak still open in the evening, savings goals close to their date. Dashboard widget                              | Done                                                            |
| Automation engine   | Morning briefing, evening review, habit reminder, meal-prep reminder, weekly sleep summary and weekly report at owner-set times and weekdays; on/off switches for the 9 reminder families. Run keys make every run happen once; failed runs retried 3 times with backoff; runs missed in the last 6 hours caught up and marked late (never ones from before the owner started); "Run now"; history kept 60 days | Done                                                            |
| AI Assistant        | Reads records only through owner-scoped tools (today, reports, tasks, events, budget, bills, stock, recipes, shopping lists, habits, suggestions; sleep only with the Health consent). Proposes tasks, one-time events and shopping items; nothing happens until the owner confirms each (overlaps ask again). No tools for payments, transactions, deletions or health records                                 | Done; Anthropic provider tested with a stubbed HTTP client only |
| Without AI          | Quick answers (today, this week, budget, what to cook, suggestions) calculated directly and labelled as such; every AI feature says plainly why it can't run                                                                                                                                                                                                                                                    | Done                                                            |
| AI Cooking Guide    | Saved recipes ranked by what is in stock (staples and "to taste" not counted, items expiring soon flagged, cost per serving from entered costs); AI recipe ideas (Filipino dishes, beginner steps with timers, substitutions, safety notes), checked with the same rules as a recipe typed by hand and labelled as estimates; saved only on request; food-safety temperatures and tips from FoodSafety.gov      | Done                                                            |
| Photo estimates     | `POST /nutrition/analyze-photo`: the photo is shrunk in the browser, estimated with confidence per item, never stored; the owner edits and confirms before anything is logged (as estimates)                                                                                                                                                                                                                    | Done                                                            |
| Settings            | "AI features" switch (off by default, dated, audited) with what it sends; Automations section                                                                                                                                                                                                                                                                                                                   | Done                                                            |
| Claude edition      | All of the above in the page; the AI is Claude through `sample` (tools for the assistant, images for photos); the engine runs while the app is open                                                                                                                                                                                                                                                             | Done, republished                                               |

### Test results (session 8)

| Suite                                                                                                                                        | Result               |
| -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `npm run typecheck`, `npm run lint` (0 errors), `prettier --check`                                                                           | Pass                 |
| Unit (`tests/unit`, 15 files)                                                                                                                | **203 / 203 passed** |
| Integration (`tests/integration`, 19 files, real MySQL)                                                                                      | **145 / 145 passed** |
| End-to-end: owner journey (7), daily management (6), finance (5), kitchen and home (6), wellbeing (2), intelligence (1), Claude edition (17) | **44 / 44 passed**   |

New coverage includes: report periods and arithmetic; missing data listed instead of zeros; the AI
summary losing sentences with invented figures; recommendations with their basis; run-once,
backoff, retry limit, catch-up window, "not before the owner existed"; weekday and next-run
calculation; reminder families switched off; the assistant's tools reading records and proposing
only valid changes, nothing changing until confirmed, overlaps asking again, sleep only with
consent, sealed messages; the Anthropic tool loop with a stubbed HTTP client; AI recipe answers
accepted only when the library would accept them; photo estimates confirmed before logging, the
photo never stored; and the same flows in the Claude edition.

Bugs found and fixed in session 8: automation runs measured their backoff against the wall clock
instead of the engine's clock; the Claude edition dropped notifications of a new type when reading
them back; a brand-new owner got the morning's briefing "late" (catch-up now ignores runs from
before the owner started).

### Known limitations

1. **The migration is hand-written.** Run `npm run db:deploy && npm run db:check` first.
2. **The Anthropic provider has not been run against the live API** from this repository; it is
   tested with a stubbed HTTP client. AI is off unless `AI_PROVIDER=anthropic` and a key are set,
   and the owner turns it on.
3. **The AI-summary check is about numbers.** It removes sentences quoting figures that aren't in
   the report; it cannot judge wording that is vague or overly upbeat without numbers.
4. **Photo estimates are rough.** The confidence shown is the AI's own; portions, oil and sauces
   are often wrong, which is why every item is edited and confirmed first.
5. **In the Claude edition automations run only while the app is open** (with a 6-hour catch-up).
6. Recommendations and briefings are in English only.

### Decisions worth knowing

- One `IntelligenceSource` interface means reports, recommendations, automations and assistant tools
  are the same code in both editions.
- The assistant has no tool that could pay, record money, delete or touch health records, so those
  can't happen even by mistake; it can only propose, and each proposal is checked with the same
  validation as the owner's own input.
- Sleep comparisons use only the owner's own goal; no general target is assumed.

---

## Bolder design (session 7)

- **Dashboard:** a live 24-hour Day Dial as the centrepiece: hour segments lit up to now, today's
  timed events as arcs on an inner ring, a needle to the glowing "now", the clock inside; beside
  it the date, a lit "Next" row with a countdown, and how much of the day has passed and how much
  is still scheduled. It keeps the same accessible description as the old day track.
- **Panels:** dashboard widgets and stat tiles take a soft light that follows the pointer, with a
  lit edge, on devices with a mouse only (`glass-spot`, `useSpotlight`).
- **Titles:** every module page shows its icon on a lit tile beside a larger, silver title
  (`PageTitle`).
- **Phones:** a solid floating bottom bar (Dashboard, Schedule, Tasks, Finance, More) with
  44 px+ targets above the home indicator; page content and toasts clear it. More opens the full
  menu; the top menu button remains.

All 42 end-to-end tests pass unchanged.

## Design refresh (session 6)

Within the specification's palette and glass brief, unchanged in colour: panels lit from above
(top-edge highlight, deeper shadow, a faint top gradient) instead of more outlines; a darker frame
for the sidebar and mobile bar; fine grain over the background so gradients don't band; lit primary
buttons, inset fields, refined segmented controls, switches and badges; open animations for dialogs,
menus and the mobile menu, and one quiet entrance per page, all off under reduced motion.

The new logo, the **Day Dial** (24 hour segments, the hours passed lit toward a glowing "now"),
is drawn by `DayDial` and also forms the dashboard's day track and the sign-in screen, where it
shows the current hour in Manila. Sources, a raster icon and a generator are in `branding/`. The
wordmark is set in sentence case. No behaviour changed; all 42 end-to-end tests pass unchanged.

---

## Phase 5: Sleep and Health

### Delivered

| Area           | Item                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Status                                                          |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Shared rules   | `sleep.ts` (nights across midnight, time in bed vs estimated sleep, analytics, CSV parsing); `health.ts` (record shapes, typing-mistake limits, CSV export, appointment summary); `health-safety.ts` (warning-sign rules, measurement thresholds, AI prompt and filter); `health-check.ts` (one result builder for both editions)                                                                                                                                                                                                                  | Done                                                            |
| Database       | Migrations `20261215070000_sleep` and `20261215080000_health`: the 6 sleep and 11 health tables named in the specification; notification types `SLEEP_REMINDER`, `HEALTH_REMINDER`                                                                                                                                                                                                                                                                                                                                                                 | Done (see limitation 1)                                         |
| Encryption     | Sleep notes and everything written in health records, checks and conversations are sealed with AES-256-GCM (`HEALTH_DATA_KEY`, required in production); only dates, times, reading kinds and reminder offsets stay in the clear                                                                                                                                                                                                                                                                                                                    | Done                                                            |
| Sleep Tracker  | Manual nights (bed, estimated fell-asleep, wake, awakenings, minutes awake, nap, quality, energy, notes, factors); last night, 7-day and weekly averages, 30-day chart, consistency (circular spread of bed and wake times), goal and on-schedule nights, naps; factor differences shown as observations only, after 3+ nights on each side; goal with wind-down and wake-up routines from the Daily Schedule; bedtime, wind-down and wake-up reminders                                                                                            | Done                                                            |
| Sleep imports  | CSV import (skips future dates and dates already recorded, never overwrites); REM, deep and light minutes shown only when the file provides them; each import can be deleted with its nights. Apple Health, Health Connect and wearables are listed as **not available**                                                                                                                                                                                                                                                                           | CSV done; device integrations not built                         |
| Health records | Optional conditions, allergies, medications (as prescribed; no dose ever suggested), readings (temperature, blood pressure, heart rate, weight), symptoms, appointments, history and wellness goals; correct, delete one, delete everything; CSV export of chosen kinds and dates; appointment summary made from records without AI                                                                                                                                                                                                                | Done                                                            |
| Health Checker | Safety rules first: emergency signs (English and some Filipino) stop the check and show the configured emergency guidance (Philippines Unified 911; NCMH Crisis Hotline for thoughts of self-harm) with a dialer link and a statement that the app calls no one; urgent signs, high readings, severe or long-lasting symptoms raise the level of care                                                                                                                                                                                              | Done                                                            |
| AI             | Only with the owner's recorded consent; minimal prompt (the check, and record names only if ticked and confirmed current); answer validated, then every statement filtered (doses, medication changes, named medicines, reassurance, certainty, phone numbers, claims of calling for help) with the count shown; the AI can never lower the rules' level; follow-up questions; dated conversation history. Server: Anthropic Messages API with the key kept on the server (off by default). Claude edition: Claude through the `sample` capability | Done; Anthropic provider tested with a stubbed HTTP client only |
| Without AI     | A rule-based result labelled "Safety rules only", with the reason AI wasn't used                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Done                                                            |
| Dashboard      | `sleep-summary` and `wellness-reminders` from real records; every dashboard widget is now built                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Done                                                            |
| Claude edition | All of the above; nights and readings in month documents; a night's id comes from its date; the AI is Claude itself                                                                                                                                                                                                                                                                                                                                                                                                                                | Done, republished                                               |

### Test results (session 5)

| Suite                                                                                                                      | Result               |
| -------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `npm run typecheck`, `npm run lint` (0 errors), `prettier --check`                                                         | Pass                 |
| Unit (`tests/unit`, 13 files)                                                                                              | **184 / 184 passed** |
| Integration (`tests/integration`, 18 files, real MySQL)                                                                    | **136 / 136 passed** |
| End-to-end: owner journey (7), daily management (6), finance (5), kitchen and home (6), wellbeing (2), Claude edition (16) | **42 / 42 passed**   |

New coverage includes: sleep sessions across midnight and after-midnight bedtimes; refusals (future
night, asleep before bed, more minutes awake than asleep); circular consistency; observation
thresholds; CSV import with skip reasons, stages and deleting an import; encrypted notes and records
in the database; owner scoping; emergency signs in English and Filipino with plain negations
("no chest pain") respected and everyday wording ("food poisoning") not escalated; emergency stops
with no AI call; consent required and withdrawable; the AI filter removing unsafe statements and
keeping careful ones; the AI unable to lower a severe rating; unusable or failed AI answers falling
back to the rules; appointment reminders that never name the appointment; and, in the Claude
edition, the AI path through a stand-in `sample` capability.

Bugs found and fixed in session 5: chart labels and summary dates used UTC dates, so a reading
taken after midnight in Manila showed under the previous day; the Claude edition's dashboard never
received the habits service, so its Habits widget showed as "not built"; a literal byte-order mark in
the CSV parser.

### Known limitations

1. **Both migrations are hand-written.** Run `npm run db:deploy && npm run db:check` first.
2. **The Health Checker's rules are not clinically validated.** They follow widely published
   first-aid guidance, are deliberately cautious, and recognise only the English and Filipino
   phrases listed in `health-safety.ts`. Wording they don't know falls back to the level the person
   chose and the general warning signs, which are always shown.
3. **The Anthropic provider has not been run against the live API** from this repository; it is
   tested with a stubbed HTTP client. AI is off unless `AI_PROVIDER=anthropic` and a key are set.
4. **No device integrations.** Apple Health, Google Health Connect and wearables need native or
   platform APIs; they are listed as not available and nothing pretends otherwise. Sleep stages are
   only shown from imported files.
5. Losing `HEALTH_DATA_KEY` makes encrypted health data unreadable. Key rotation is not built
   (Phase 8 backups will need it).
6. In the Claude edition health data is in the owner's private Claude storage but not separately
   encrypted by the app, and the emergency guidance uses the built-in Philippine defaults.
7. Emergency numbers were verified on 15 December 2026; they are configuration, not code, so they
   can be corrected without a release.

### Decisions worth knowing

- The AI can only raise the level of care, never lower it, and emergency signs are never sent to an
  AI at all.
- A record's reminder says only "Health appointment" and the time, so lock screens and notification
  lists don't reveal health details.
- Readings charts have no "normal range" shading. A calm note appears only when the latest reading
  crosses a published first-aid threshold.
- Factor patterns in sleep are worded as "on nights with X you slept …", never as causes.

---

## Phase 4: Independent Living

### Delivered

| Area           | Item                                                                                                                                                                                                                                                      | Status                  |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| Shared rules   | Quantities in thousandths and nutrition as integers (`kitchen.ts`); chore schedules (`household.ts`); habit streaks and goal periods (`habits.ts`), all used by the server and both clients                                                               | Done                    |
| Database       | 18 tables over six migrations (`20261215010000_recipes` … `20261215060000_habits_goals`); notification types `INVENTORY_ALERT`, `CHORE_REMINDER`                                                                                                          | Done (see limitation 1) |
| Recipes        | Library with categories, favorites, search by ingredient, difficulty, times, equipment, temperature, safety notes; exact quantities; estimated cost and nutrition per serving (labelled as estimates unless from a label); scaling; cook mode with timers | Done                    |
| Nutrition      | Daily targets (set by the owner, none suggested); log from own foods, recipes or manual entry; raw, cooked and packaged kept separate; snapshots that never change; water; consumed and remaining; macro chart; weekly report                             | Done                    |
| Meal planner   | Week and month views; breakfast, lunch, dinner, snacks; estimated cost and nutrition per day and week; history; a plan becomes a meal only when confirmed, once, and only then can it log nutrition; grocery list from the plan                           | Done                    |
| Groceries      | Shopping lists with estimated and actual prices; list from the meal plan less stock; confirming the purchase records one Groceries expense for the amount paid (estimates never); inventory with expiry, low stock, usage history, cooking deducts        | Done                    |
| Household      | Chores daily, weekly (chosen days), monthly (short months use their last day) or once; every N; overdue; reminders at a set time; history; links to household supplies and utility bills                                                                  | Done                    |
| Habits, goals  | Daily habits with planned rest days, or N times a week; rest days; current and best streaks; calendar; habits can go with a routine; goals overall, daily or weekly, with entries and an optional habit that counts                                       | Done                    |
| Dashboard      | `planned-meals`, `nutrition-today`, `household-reminders`, `habit-completion` from real records                                                                                                                                                           | Done                    |
| Claude edition | All of the above; logs and plans in month documents; ids derived from their source wherever doing something twice must be impossible (meal eaten, grocery expense, chore day, habit day)                                                                  | Done, republished       |

The AI Cooking Guide module, AI recipe suggestions and nutrition photo analysis belong to Phase 6
and are not built.

### Test results (session 4)

| Suite                                                                                                       | Result               |
| ----------------------------------------------------------------------------------------------------------- | -------------------- |
| `npm run typecheck`, `npm run lint`, `prettier --check`                                                     | Pass                 |
| Unit (`tests/unit`, 11 files)                                                                               | **155 / 155 passed** |
| Integration (`tests/integration`, 16 files, real MySQL)                                                     | **124 / 124 passed** |
| End-to-end: owner journey (7), daily management (6), finance (5), kitchen and home (6), Claude edition (13) | **37 / 37 passed**   |

New coverage includes: recipe scaling and costs; nutrition snapshots that survive editing and
deleting a food; raw/cooked separation; remaining against targets; weekly averages over logged days;
a planned meal not counting until confirmed, confirmed once, undo removing its entry; grocery lists
scaled and merged by name and unit, less stock; estimates kept out of Finance until a purchase is
confirmed, then one expense; stock never below zero; low-stock and expiry notices; recipes deducting
stock; chore schedules (every N, chosen weekdays, the 31st in short months), overdue, reminders;
streaks with rest days and an open today; weekly targets; goals with a linked habit; owner scoping
everywhere; and each module in the Claude edition.

### Known limitations

1. **These six migrations are hand-written** as well. Run `npm run db:deploy && npm run db:check`
   first.
2. **No built-in food database.** Nutrition numbers come from the owner (package labels or their
   own estimates, always marked). A real database needs a licensed source such as the FNRI
   Philippine Food Composition Tables or USDA FoodData Central; none is bundled or invented.
3. Units are never converted (cups to grams, kg to g). Stock and ingredients match only on the same
   name and unit.
4. Nutrition targets are the owner's own; the app gives no diet advice and suggests no numbers.
5. In the Claude edition, confirming one shopping trip on two devices at the same moment records one
   expense but could add the items to inventory twice.
6. AI features of this phase (cooking guide, recipe suggestions, photo analysis) are Phase 6.

### Decisions worth knowing

- History is copied, not referenced: a nutrition entry keeps the name and totals it was logged with.
- The only path from a plan to a meal is "Mark as eaten", which asks how much was eaten and whether
  to log it.
- Daily chores are never "overdue": a missed day is missed, so they don't pile up.
- Streaks are presented as consistency. Nothing in the app links a streak to health results.

---

## Phase 3: Finance

### Delivered

| Area           | Item                                                                                                                                                                                                                                                | Status                  |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| Money          | Integer-centavo arithmetic shared by all three runtimes; amounts as decimal strings on the wire and `DECIMAL(15,2)` in MySQL; no floating point anywhere money is handled                                                                           | Done                    |
| Database       | `payment_methods`, `transactions`, `budgets`, `budget_categories`, `bills`, `bill_payments`, `savings_goals`, `savings_entries`; four new notification types                                                                                        | Done (see limitation 1) |
| Transactions   | Income and expenses with the specification's 14 expense categories and 6 payment methods; filters, search, totals; monthly summary; CSV export                                                                                                      | Done                    |
| Budgets        | Monthly plan; the specification's living-budget formula; daily allowance; category limits and reserved essentials; no double counting of bills, savings or reserves; alerts at 50/80/100% (each level can be turned off)                            | Done                    |
| Bills          | Recurring (monthly, quarterly, yearly) and one-time; due dates that never skip short months; reminders and overdue notices at 8:00 Manila; pay-once in one database transaction with exactly one linked expense; payment history with undo; archive | Done                    |
| Savings        | Goals and emergency fund; ledger of contributions and withdrawals; balances computed, never stored; row lock prevents overdrawing; milestones at 25/50/75/100% with notifications                                                                   | Done                    |
| Dashboard      | `daily-allowance`, `monthly-budget`, `upcoming-bills`, `savings-progress` from real records                                                                                                                                                         | Done                    |
| Web app        | Finance, Budget Planner, Bills & Payments and Savings pages; charts with hover read-outs and screen-reader tables                                                                                                                                   | Done                    |
| Claude edition | All of the above in the page; transactions grouped in one storage document per month (merged writes); a bill payment and its expense are one document; CSV through Claude's download prompt                                                         | Done, republished       |

### Test results (session 3)

| Suite                                                                                | Result               |
| ------------------------------------------------------------------------------------ | -------------------- |
| `npm run typecheck`, `npm run lint`, `prettier --check`                              | Pass                 |
| Unit (`tests/unit`, 9 files)                                                         | **137 / 137 passed** |
| Integration (`tests/integration`, 10 files, real MySQL)                              | **96 / 96 passed**   |
| End-to-end: owner journey (7), daily management (6), finance (5), Claude edition (7) | **25 / 25 passed**   |

New coverage includes: exact totals (0.10 + 0.20 = 0.30); CSV signs, quoting and formula-safe text;
owner scoping; the budget formula and allowance rounding; bills due on the 31st; two simultaneous
payments of one due date (one succeeds); two simultaneous withdrawals (one succeeds); linked
expenses guarded; payment undo; reminders and alerts sent once; milestones; the four widgets; and, in
the Claude edition, month documents, one-document payments, alerts and withdrawals.

### Known limitations

1. **The third migration is hand-written** too (`20261214120000_finance`). Run
   `npm run db:deploy && npm run db:check` before anything else.
2. One currency (PHP). Transfers between your own accounts and account balances are not modelled;
   record them as income and expense if you want them in the totals.
3. A savings contribution isn't automatically an expense. If you also log it as an expense, use the
   Savings category: it then doesn't count as spending, up to the planned savings.
4. Savings entries can't be edited or deleted; correct a mistake with the opposite entry, as a ledger
   should.
5. In the Claude edition, two devices withdrawing from one goal at the same moment could both pass
   the balance check (the server edition locks the row).

### Decisions worth knowing

- Bills are reserved in the budget at their due-month amount, and their payments are excluded from
  living spending, so a bill is never counted twice.
- Paying a bill defaults to its earliest unpaid due date, so overdue bills are paid in order.
- Budget alerts are condition-based and checked by the reminders job each minute; each level fires
  once per month.

---

## Remaining roadmap

All phases in the specification are built. Possible next steps:

- Build and sign the Windows installer (CI workflow, a code-signing certificate).
- Rotation of `HEALTH_DATA_KEY` (re-encrypt health notes with a new key).
- Off-machine automatic backups (copy each one to object storage).
- More offline changes (notes, habits, schedule edits), each with its own conflict rules.
- Email delivery for notifications.
- Moving data between the Claude edition and the self-hosted edition.

---

## Session log

| Session | Date       | Summary                                                                                                                                   |
| ------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 1       | 2026-12-14 | Workspace was empty. Built Phase 1 end to end; all suites green.                                                                          |
| 2       | 2026-12-14 | Built Phase 2 end to end; built and published the Claude edition; all suites green.                                                       |
| 3       | 2026-12-14 | Built Phase 3 (Finance) in both editions; republished the Claude edition; all suites green.                                               |
| 4       | 2026-12-15 | Built Phase 4 (Independent Living) in both editions; republished; all suites green.                                                       |
| 5       | 2026-12-15 | Built Phase 5 (Sleep and Health) in both editions; republished; all suites green.                                                         |
| 6       | 2026-12-15 | Visual redesign and the Day Dial logo (see branding/); republished; all suites green.                                                     |
| 7       | 2026-12-15 | Bolder design: live Day Dial hero, lit panels, page titles, phone bottom bar; all suites green.                                           |
| 8       | 2026-12-15 | Built Phase 6 (Intelligence) in both editions; republished; all suites green.                                                             |
| 9       | 2026-12-16 | Built the Shared Partner Assistant System (P1–P6); republished; all suites green.                                                         |
| 10      | 2026-12-17 | Built Phases 7 and 8 (Windows app, offline, backups, review, performance, deployment); free-hosting guide; republished; all suites green. |
