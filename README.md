# SOLO LIVING SCHEDULE

**Your day. Your money. Your life.**

> **V2 in progress: Solo and Partner mode with two real accounts.** Phases 1 to 3 of the V2
> roadmap are built and tested. Anyone can create an account, choose **Solo mode** or **Partner
> mode** in a short setup wizard, and connect with one partner who has their own independent
> account. Each person keeps a private life; a partner switches to the other person's workspace
> to help, within permissions the server enforces. Phase 2 adds **private or shared** schedules
> and tasks, **roles** (Partner, Viewer, Household helper or a custom one), partner access to
> meals, groceries, chores, habits, sleep and money when the owner allows it, and the
> **Together** page: both lives on one shared calendar, time you're both free, and an activity
> feed. Phase 3 adds repeating tasks, comments and a change history on tasks and events, an
> agenda view, free times offered when plans overlap, a shared household checklist that takes
> turns, habits measured in minutes or pages with reminders, achievements and shared challenges.
> Phase 4 keeps money private by default, adds shared expenses with splitting and settling up,
> meals planned for two that each person logs to their own nutrition record, corrections of
> logged food, and a private Wellness page (exercise, water, daily check-ins with a journal).
> Phase 5 suggests a better day (overlaps moved, tasks given a time), meals from your recipes
> against your own targets, a daily summary on a dashboard whose widgets you can resize, and
> new assistant tools; every change still waits for your confirmation.
> Phase 6 readies it for real use: a security test suite, faster dashboard and reports, phone
> and tablet checks, the Windows app rebuilt, friendlier errors, and `npm run preflight` to
> check a server before it goes live. All six V2 phases are done.
> See [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md#v2-phase-6-production) and,
> for XAMPP on Windows, [docs/XAMPP.md](docs/XAMPP.md).

A personal life-management operating system for one owner: schedule, tasks, money, meals, sleep,
health information, household and habits in one private app. The owner can invite one partner
who helps run the schedule from her own account, within permissions he sets. It runs as a web application, as a
Windows desktop application, and inside Claude.

> **Build status: all eight phases are built and tested**: Foundation, Daily Management,
> Finance, Independent Living, Sleep and Health, Intelligence, the Windows app and offline
> support (Phase 7), and backups, security review, performance and deployment (Phase 8), plus
> the Shared Partner Assistant System. What was not verified, and what is left for later, is
> listed in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).
>
> To put it online for free, follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
>
> It also runs **inside Claude** as a private app with no server to host: see
> [docs/CLAUDE_EDITION.md](docs/CLAUDE_EDITION.md).

---

## What works today

- **Owner account**: first-run setup that permanently closes registration, sign-in and sign-out,
  password change, signed-in device management, and a CLI password reset.
- **Security**: Argon2id password hashing, server-side sessions with idle and absolute expiry,
  signed CSRF tokens bound to the session, account lockout, rate limiting, strict security headers,
  and an audit log of every security event.
- **Dashboard foundation**: a Manila-time command center with a live 24-hour "day track", a widget
  framework where you can reorder (drag and drop or keyboard) and hide widgets, with the layout saved
  to the database, and an account-and-security widget built from real records.
- **Design system**: a midnight navy, cyan and soft-blue palette, layered glass, Sora and Instrument
  Sans typography, and accessible shadcn/ui-based components shared across apps. One motion system
  with four speeds, reduced-motion support and a low-power mode ([docs/MOTION.md](docs/MOTION.md)).
- **App frame**: a sidebar that collapses to icons, search across your records and pages (Ctrl or
  Cmd with K), quick create, an alerts panel, and on phones a bottom bar with a create button.
  Search follows partner permissions on the server.
- **Daily Schedule**: day, week and month views in Manila time; events that repeat daily, on chosen
  weekdays or monthly; edit one occurrence or the whole series; drag and drop to reschedule (or
  "Reschedule this one" from the keyboard); overlaps are warned about and saved only when you
  confirm; identical repeating series are refused. Filter by title, place or category, duplicate an
  event, and see completed and cancelled ones at a glance.
- **Routines**: morning and evening routines with checklists you tick off each day.
- **Tasks**: quick add, due dates and times, nine categories, four priorities, reminders, and
  overdue detection, grouped as Overdue, Today, Tomorrow, Next 7 days, Later and No due date.
- **Notifications**: reminders for events, routines and tasks, and overdue notices, created by a
  background job that never duplicates one; an unread badge and in-app alerts.
- **Dashboard**: today's schedule on the day track, live Today's schedule, Tasks and Weekly
  productivity widgets, all from real records. Week start (Monday or Sunday) is a setting.
- **Finance**: income and expenses in pesos with 14 categories and 6 payment methods, filters and
  search, spending charts by category and by day, CSV export. Money is exact (DECIMAL, integer
  centavos).
- **Budget Planner**: the month's plan, the specification's living-budget formula line by line,
  the daily allowance, category limits and reserved essentials, alerts at 50, 80 and 100%.
- **Bills & Payments**: recurring and one-time bills, reminders and overdue notices; paying records
  exactly one expense and can't be repeated for the same due date; history with undo.
- **Savings**: goals and an emergency fund with a ledger of contributions and withdrawals, balances
  that can't go negative, milestones at 25, 50, 75 and 100%.
- **Recipe Library**: recipes with exact quantities, steps with timers, safety notes, estimated
  cost and nutrition per serving (marked as estimates unless from a label), scaling, and a
  step-by-step cook mode.
- **Nutrition Tracker**: your own targets, food list (raw, cooked and packaged kept apart), logging
  from foods, recipes or by hand, water, consumed and remaining, a macro chart and a weekly report.
  Entries are snapshots, so history never changes.
- **Meal Planner**: week and month plans with estimated cost and nutrition. A planned meal counts
  only when you confirm you ate it. Builds a grocery list from the plan.
- **Grocery Manager**: shopping lists with estimated and actual prices; spending reaches Finance only
  when you confirm the purchase. Pantry, fridge, freezer and household inventory with expiry dates,
  low-stock warnings and usage history; cooking a recipe can take its ingredients out of stock.
- **Household**: chores daily, weekly, monthly or once, with reminders, overdue chores and history.
- **Habit Tracker and Goals**: daily or weekly habits with rest days, streaks and a calendar; goals
  for the day, the week or overall, which can count a habit.
- **Sleep Tracker**: nights that cross midnight, with time in bed kept apart from estimated sleep;
  quality, energy, naps and factors; weekly and monthly trends, bedtime and wake-time consistency,
  a duration goal with wind-down and wake-up routines, reminders, and patterns shown as
  observations, never causes. CSV import (Apple Health, Health Connect and wearables are listed as
  not available).
- **Health Checker AI**: optional, encrypted health records (conditions, allergies, medications,
  readings, symptoms, appointments), a symptom checker whose safety rules run first and stop at
  emergency signs with the configured emergency number (Philippines Unified 911), optional AI with
  your consent whose answers are filtered and can never lower the level of care, dated history,
  an appointment summary made from your records, CSV export and one-step deletion. It is not a
  doctor and not an emergency service.
- **Reports & Analytics**: daily, weekly and monthly reports calculated from your records (money,
  bills, savings, budget, tasks and time, habits, meals and food, sleep), with gaps shown as gaps,
  rule-based suggestions that say what they're based on, saved weeks, and an optional AI summary
  that can't add numbers of its own.
- **Automations**: morning briefing, evening review, habit and meal-prep reminders, weekly sleep
  summary and weekly report at times you choose, plus switches for every reminder family. Runs
  happen once, failures are retried, and recent missed runs catch up. No AI needed.
- **AI Assistant**: optional; reads your records through permission-checked tools, proposes tasks,
  events and shopping items that you confirm one by one, and never pays, records money, deletes or
  touches health records. Quick calculated answers work with no AI.
- **AI Cooking Guide**: recipes ranked by what's in your pantry and fridge, optional AI recipe ideas
  (Filipino dishes, beginner steps, timers, substitutions) labelled as estimates, food-safety
  temperatures; **photo estimates** for the Nutrition Tracker that you check before logging.
- **Shared partner workspace** (self-hosted edition): invite one partner with a one-time link;
  she signs in with her own password and gets an **Assistant Command Center** (right now and
  next, what needs attention, today's plan, tasks, lifestyle and consistency, notes), a
  rule-based planner ("Move the workout to 6 PM", "Find a free hour tomorrow afternoon") that
  proposes and waits for confirmation, notes and suggestions, discussions per schedule or task
  with reactions, and live updates on both screens. Every permission is enforced by the server;
  health records and the AI are never shared, and private schedules and tasks stay private; the
  owner sees who did what and can remove access instantly. V2 adds roles, shared modules and the
  **Together** page. See [docs/API.md](docs/API.md#v2-collaboration-phase-2).
- **Backup & Restore**: encrypted backups you download with your own passphrase, automatic daily
  and weekly backups on the server (checked after writing, oldest removed), health and sleep
  records only with your consent, a restore that shows what will change first and replaces
  everything in one checked step, CSV exports, and "delete all data". See
  [docs/BACKUP.md](docs/BACKUP.md).
- **Works offline**: the app opens without a connection and shows the last data you saw; new
  tasks, completed tasks and new income or expenses made offline are sent once you're back,
  exactly once each.
- **Windows app**: an installer with a Start menu entry, Windows notifications for reminders, a
  tray icon, and a first-run screen to choose your server; locked down like a browser tab. See
  [docs/DESKTOP.md](docs/DESKTOP.md).
- **Navigation** for all 22 modules.
- **Claude edition**: the same app built to run inside Claude, with data saved privately in your
  Claude account ([docs/CLAUDE_EDITION.md](docs/CLAUDE_EDITION.md)).
- **Free on-device app**: the Claude edition's app as an installable, offline app on GitHub Pages,
  with everything saved on your own device and a backup file to move it
  ([docs/ON_DEVICE_APP.md](docs/ON_DEVICE_APP.md)). Live at
  https://darkninjasea.github.io/solo-living-schedule/.

## Technology

| Layer    | Choice                                                                                                   |
| -------- | -------------------------------------------------------------------------------------------------------- |
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS 4, shadcn/ui (Radix), TanStack Query, React Router 7, dnd-kit |
| Backend  | Node.js 22, Express 5, TypeScript, Zod 4, pino                                                           |
| Database | MySQL 8 (InnoDB, utf8mb4), Prisma 7 with the MariaDB driver adapter                                      |
| Tests    | Vitest (unit + integration against real MySQL), Playwright (end-to-end)                                  |
| Desktop  | Electron 45 + Electron Builder (NSIS installer for Windows), electron-updater                            |

Currency is the Philippine Peso (₱). Every timestamp is stored in UTC and shown in Asia/Manila time,
whatever the device's own time zone.

## Quick start (Windows, macOS or Linux)

### 1. Install prerequisites

- **Node.js 22 LTS** (22.12 or newer): <https://nodejs.org>
- **MySQL 8.0 or 8.4, or MariaDB 10.4+ (XAMPP)**. With XAMPP, follow
  [docs/XAMPP.md](docs/XAMPP.md). A `docker-compose.yml` is included as an alternative (see
  [docs/DATABASE.md](docs/DATABASE.md)).

### 2. Create the database user

In MySQL Shell, Workbench or the `mysql` client, signed in as root:

```sql
CREATE USER 'sls'@'localhost' IDENTIFIED BY 'choose-a-strong-password';
CREATE USER 'sls'@'127.0.0.1' IDENTIFIED BY 'choose-a-strong-password';
CREATE DATABASE solo_living_schedule CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- Development: Prisma's `migrate dev` needs to create a temporary shadow database,
-- and the test suites create *_test databases.
GRANT ALL PRIVILEGES ON *.* TO 'sls'@'localhost';
GRANT ALL PRIVILEGES ON *.* TO 'sls'@'127.0.0.1';
```

For production, grant only what the app needs (see [docs/DATABASE.md](docs/DATABASE.md)).

### 3. Configure

```bash
# Windows (cmd):  copy .env.example .env
cp .env.example .env
```

Edit `.env`. At minimum, set `DATABASE_URL`, `TEST_DATABASE_URL` and a random `SESSION_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

### 4. Install, migrate, run

```bash
npm install
npm run db:deploy      # creates the tables from database/migrations
npm run db:check       # confirms the database matches schema.prisma ("No difference detected")
npm run db:generate    # generates the Prisma client
npm run dev            # API on http://127.0.0.1:4000, web app on http://127.0.0.1:5173
```

Open <http://127.0.0.1:5173>. On the first visit you create the first account, which also
looks after the server (backups and restores). Anyone else then signs up from the welcome page
(or, with `REGISTRATION=invite-only`, only through a partner invitation).

## Commands

| Command                            | What it does                                                           |
| ---------------------------------- | ---------------------------------------------------------------------- |
| `npm run dev`                      | API (auto-restarting) and web app (hot reload) together                |
| `npm run build`                    | Generates the Prisma client, builds the web app and the API bundle     |
| `npm start`                        | Runs the built API. Set `SERVE_WEB_DIST=true` to serve the web app too |
| `npm run typecheck`                | TypeScript across every workspace and the tests                        |
| `npm run lint` / `npm run format`  | ESLint / Prettier                                                      |
| `npm test`                         | Unit and integration tests                                             |
| `npm run test:unit`                | Unit tests only (no database needed)                                   |
| `npm run test:integration`         | API tests against a real MySQL database (`TEST_DATABASE_URL`)          |
| `npm run test:e2e`                 | Playwright browser tests against a built app (both editions)           |
| `npm run build:claude -w @sls/web` | Builds the Claude edition into `apps/web/dist-claude`                  |
| `npm run build:device -w @sls/web` | Builds the free on-device app into `apps/web/dist-device`              |
| `npm run db:migrate`               | Development: create/apply migrations (`prisma migrate dev`)            |
| `npm run db:deploy`                | Production: apply pending migrations (`prisma migrate deploy`)         |
| `npm run db:status`                | Show which migrations are applied                                      |
| `npm run db:check`                 | Fail if the database differs from `schema.prisma` (drift check)        |
| `npm run db:studio`                | Browse the database in Prisma Studio                                   |
| `npm run owner:reset-password`     | Reset the owner password from the server's terminal                    |
| `npm run start -w @sls/desktop`    | Opens the Windows app shell in development                             |
| `npm run dist:win -w @sls/desktop` | Builds the Windows installer (on Windows, or by the CI workflow)       |
| `npx tsx tests/perf/measure.ts`    | Measures API response times on generated data                          |

Before the first e2e run, install the test browser once with `npx playwright install chromium`,
or point `PLAYWRIGHT_CHROMIUM_EXECUTABLE` at an installed Chrome.

Reminders are checked every `REMINDERS_INTERVAL_SECONDS` (default 60; see `.env.example`).

## Production deployment (single server)

The full guide, including a free host and Docker, is [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
The short version, without Docker:

```bash
npm ci
npm run build
npm run db:deploy
# .env: NODE_ENV=production, SERVE_WEB_DIST=true, SETUP_TOKEN=<random>, a strong SESSION_SECRET,
#       HEALTH_DATA_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")
# optional AI for the Health Checker: AI_PROVIDER=anthropic, ANTHROPIC_API_KEY=<key>
npm start
```

Keep a copy of `HEALTH_DATA_KEY` somewhere safe and separate from database backups: health
records can't be read without it.

Serve it over HTTPS behind a reverse proxy (set `TRUST_PROXY=1`). In production, cookies are
`Secure` and `__Host-` prefixed, and HSTS is on. Set `SETUP_TOKEN` so nobody else can claim a
fresh install before you do. Details are in [docs/SECURITY.md](docs/SECURITY.md).

## Repository layout

```
solo-living-schedule/
├── apps/
│   ├── web/                  React + Vite client (components, pages, layouts, hooks,
│   │                         services, stores, features, styles)
│   └── desktop/              Electron Windows app (main process, preload, local pages)
├── packages/
│   ├── shared/               constants, module registry, widget registry, time helpers, API types
│   ├── validation/           Zod schemas used by both the API and the web client
│   └── ui/                   design tokens, Tailwind theme, shadcn/ui-based components
├── server/                   Express API (config, middleware, modules, services, jobs, utils)
├── database/
│   ├── schema.prisma         the single authoritative schema
│   ├── migrations/           ordered SQL migrations
│   └── seeders/              (intentionally empty, see its README)
├── tests/                    unit/, integration/, e2e/, support/, perf/
└── docs/                     architecture, API, database, security
```

## Documentation

- [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md): what is done, tested, pending and known to be limited
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): system design and conventions
- [docs/MOTION.md](docs/MOTION.md): the motion system and its rules
- [docs/AUDIT_2026-12.md](docs/AUDIT_2026-12.md): the December 2026 audit, repairs and what is left
- [docs/API.md](docs/API.md): every implemented endpoint
- [docs/DATABASE.md](docs/DATABASE.md): schema, migrations, rollbacks
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): hosting it (free on Oracle Cloud), Docker, settings
- [docs/BACKUP.md](docs/BACKUP.md): backups, restore, recovery and the file format
- [docs/DESKTOP.md](docs/DESKTOP.md): the Windows app, its security, building the installer
- [docs/PERFORMANCE.md](docs/PERFORMANCE.md): measurements and what was optimized
- [docs/SECURITY_REVIEW.md](docs/SECURITY_REVIEW.md): the Phase 8 review and remaining risks
- [docs/PARTNER_PLAN.md](docs/PARTNER_PLAN.md): how the shared partner workspace was planned and built
- [docs/SECURITY.md](docs/SECURITY.md): authentication, sessions, CSRF, headers, threat notes
- [docs/CLAUDE_EDITION.md](docs/CLAUDE_EDITION.md): running the app inside Claude, its limits, and republishing
