# Architecture

## Overview

```
 Browser (React SPA)                     Windows app (Electron, Phase 7)
        │  same-origin /api/v1 (cookie session + CSRF header)
        ▼
 Express 5 API ── middleware: request id + logging → helmet → JSON body → cookies
        │          → rate limit → session loader → CSRF → router → error handler
        │
        ├── modules/   auth · settings · dashboard · audit · system ·
        │              categories · schedules · tasks · notifications    (routes + services)
        ├── services/  session · csrf · audit · password · job-runner    (shared business logic)
        ├── jobs/      session cleanup (hourly) · reminders (every minute)
        └── Prisma 7 client ── MariaDB driver adapter ── MySQL 8 (solo_living_schedule)
```

In development, Vite (port 5173) proxies `/api` to Express (port 4000), so the browser sees one
origin. In production, Express serves the built SPA itself (`SERVE_WEB_DIST=true`), which keeps the
same single-origin model. That model is what lets the session cookie be `SameSite=Strict` with no
CORS configuration.

## Monorepo

npm workspaces. Internal packages (`@sls/shared`, `@sls/validation`, `@sls/ui`) export TypeScript
source directly. Vite, tsx and Vitest compile them on the fly, and `tsup` bundles them into the
server build. There is no separate build step for packages.

| Package           | Responsibility                                                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `@sls/shared`     | Product constants, the 22-module registry with phase/status, the dashboard widget registry, Manila time helpers, API wire types |
| `@sls/validation` | Zod schemas. The server validates every request with them; the web forms validate with the same schemas before sending          |
| `@sls/ui`         | Design tokens, the Tailwind v4 theme, and shadcn/ui-style components                                                            |
| `@sls/server`     | REST API, Prisma schema client, jobs, CLI scripts                                                                               |
| `@sls/web`        | React client                                                                                                                    |

## Server conventions

- **Business logic lives in services**, never in route handlers or UI components. Route handlers
  parse input (`parseWith(schema, …)`), call one service method, and shape the response.
- **Dependency injection by context**: `createApp(ctx)` receives `{ config, prisma, logger }` and
  builds its services. Tests build isolated apps the same way.
- **Configuration** is parsed once by `loadConfig()` (Zod). Invalid configuration stops startup with
  a list of every problem. Production refuses placeholder secrets and insecure cookies.
- **Errors**: services throw `AppError` (status, stable `code`, user-facing message, optional field
  details). The central error handler maps body-parser and Prisma errors too, and never leaks stack
  traces. Every error body carries a `requestId` that matches the `X-Request-Id` header and logs.
- **Owner scoping**: every query on user data filters by the authenticated owner's id, including
  deletes (`deleteMany({ where: { id, userId } })`). An integration test proves the owner cannot
  touch another user's rows.
- **Transactions** wrap multi-row writes (setup, login, password change) so audit entries and data
  commit together.
- **Logging**: pino JSON logs with redaction for cookies, CSRF headers and any password or token field.

## Time and money

- Every `DateTime` column is `DATETIME(3)` in UTC. The driver adapter writes UTC, and every
  connection runs `SET time_zone = '+00:00'` so database-side defaults are UTC too. The integration
  suite runs in `TZ=Asia/Manila` to prove nothing shifts by +08:00.
- The UI formats with `Intl` and an explicit `timeZone: 'Asia/Manila'`, so a laptop set to another
  zone still shows Manila time (verified by e2e tests run in Los Angeles and Tokyo time).
- Money (Phase 3) must use `Decimal @db.Decimal(15, 2)` and decimal arithmetic. Floats are not allowed.

## Dashboard model

`DASHBOARD_WIDGETS` (shared) defines every widget, its source module and the phase that ships it.
The server only computes **visible** widgets. A widget whose phase has not shipped returns
`{ status: 'not_implemented', availableInPhase }` and never placeholder numbers. The owner's layout
(`[{ id, visible }]`) is stored as JSON in `user_settings.dashboard_layout`. `normalizeDashboardLayout`
repairs stale layouts by dropping unknown widgets and appending new ones, so adding a widget in a later
phase needs no data migration.

## Daily management model (Phase 2)

- **Recurrence** lives in `@sls/shared` (`recurrence.ts`) so the server, the web client and the
  Claude edition expand series the same way. Rules are anchored to wall-clock time in Asia/Manila:
  a 7:00 routine stays at 7:00. Series are expanded on read for the requested range and never
  materialised per day; moved and cancelled occurrences are exceptions keyed by the start the rule
  produced. Expansion is capped (`MAX_ITERATIONS`) so a malformed rule can't run away.
- **Conflicts** are warnings, never silent changes. `findConflictsBetween` compares the candidate
  occurrences (a series over the next 90 days) with what already exists. The server answers
  `409 SCHEDULE_CONFLICT` with the overlaps; the client's `useConflictGuard` shows them and resends
  with `confirmConflicts: true` only if the owner chooses "Save anyway".
- **Duplicates**: `recurrenceSignature` normalises a series (title, kind, local times, duration,
  rule). A matching series with overlapping dates is refused with `409 DUPLICATE_SCHEDULE`, backed by
  a unique key in the database.
- **Overdue**: date-only tasks are overdue from the next local midnight; timed tasks from their due
  time (`taskOverdueAt`).
- **Reminders job**: `JobRunner` keeps each job's state in `scheduled_jobs`: a lease lock so two
  processes never run it at once, a cursor that advances only after a successful run, three
  attempts with backoff, at most 24 hours of catch-up after downtime, and each run looks back at
  least 15 minutes so a reminder edited just after a run is still caught. `ReminderService.dispatch(window)` turns reminders that fall in the window into
  notifications with dedupe keys, so overlapping windows and retries are harmless. It is
  deterministic and uses no AI.

## Claude edition

The same React app can also be built to run inside Claude as an artifact
(`npm run build:claude -w @sls/web`), with no server. `services/api.ts` sends each `/api/v1`
request to `src/local/router.ts` instead of the network; that router validates with the same Zod
schemas and runs a port of the Phase 2 services (`src/local/services.ts`) against an in-memory
store kept in step with Claude's private per-user storage. The screens are unchanged apart from
features that need a server (password, devices, security activity, sign-out, system alerts).
Details, limits and how to republish are in [CLAUDE_EDITION.md](CLAUDE_EDITION.md).

**Keeping the editions in step.** Every rule both editions use belongs in `@sls/shared` or
`@sls/validation`. When a later phase adds server logic, either port it to `src/local/` with tests
in `tests/unit/claude-edition.test.ts`, or leave that module out of the Claude edition and say so.

## Frontend conventions

- Server state lives in TanStack Query. A global handler turns any 401 into "signed out", and the
  route guard sends the owner to sign in, then back to the page they asked for.
- `services/api.ts` handles CSRF: it fetches a token once, sends it on every state-changing request,
  retries once when the server reports it stale, and keeps the newest token the server issues.
- Pages are lazy-loaded per route.
- Accessibility: skip link, landmarks, labelled form fields with linked errors, visible focus rings,
  keyboard drag-and-drop with spoken announcements, and `prefers-reduced-motion` respected.

## Adding a module (pattern for Phases 2–6)

1. Add models to `database/schema.prisma` and create a migration (`npm run db:migrate -- --name …`).
2. Add Zod schemas to `packages/validation`, and wire types to `packages/shared`.
3. Add `server/src/modules/<module>/` with `*.service.ts` (logic) and `*.routes.ts` (HTTP). Mount it
   behind `requireAuth` in `app.ts`.
4. Flip the module's `status` in `packages/shared/src/modules.ts` and its widgets' data builders in
   `dashboard.service.ts`.
5. Add the page under `apps/web/src/features/<module>/` and route it in `App.tsx`.
6. Write unit, integration and e2e tests, then update `IMPLEMENTATION_STATUS.md`.
