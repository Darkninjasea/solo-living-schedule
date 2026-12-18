# Shared Partner Assistant System: plan

From the upgrade specification of 15 December 2026. The owner (Allan) invites one partner, who
gets her own login and works in a shared workspace on the owner's schedule, tasks and notes, within
permissions the owner sets. Built into the existing app; nothing is duplicated or removed.

## What the inspection found

- `users` already holds the owner (`is_owner` unique). Sessions, Argon2id, CSRF, lockout, rate
  limits and `audit_logs` exist and are reused; registration stays closed except through a valid
  invitation.
- Every record is owned by `user_id` (the owner). The partner never owns the owner's records: she
  acts on them through the workspace, and each change records who made it.
- Schedules (events and routines, recurrence, exceptions, reminders, conflicts) and tasks exist;
  they gain creator, last editor, status, priority and an optional assignee. No second scheduling
  module.
- `notifications` are per user; they gain an actor. Notification preferences are added.
- `audit_logs` is the activity log (user, action, entity, time, small metadata); it is not
  duplicated.

## Decisions

- **Server edition only.** The Claude edition has one private user and no separate logins; it says
  plainly that partner sharing needs the self-hosted version.
- **Access is resolved on the server for every request**: the session's user, their role (owner or
  partner), the workspace and the partner's permissions. Shared routes use the workspace owner's
  id for data and the signed-in user's id as the actor. Every other route is owner-only (403).
- **Locked permissions**: account security, deleting the owner's account and system-wide settings
  are never available to a partner, so the owner keeps control of the account.
- Deleting as the partner needs an explicit confirmation (`?confirm=true`) on the API, not only a
  dialog.
- Health records and sleep logs are never shared. Finance is shared only if the owner turns on
  "Manage financial transactions".
- **Real-time sync** with Server-Sent Events over the existing session cookie (one server
  instance); the client refetches what changed. Pages also refetch on focus as a fallback.
- **Email notifications** are a preference only until a mail server is configured; the app says so.
- **Planning for the partner is rule-based, not AI** (changed during the build). The Phase 6 AI
  assistant reads finance, reports and (with consent) sleep, none of which the partner may see,
  and sending the owner's data to an AI provider on someone else's request needs its own consent
  design. Instead the Command Center has a planner that understands short instructions without
  any AI service, finds the item, shows the exact change and any overlaps as a labelled
  suggestion, and applies it only on "Confirm", through the same permission-checked API. A later
  phase can add an AI path behind the same proposal card.
- **Finance** (added during the build): "Manage financial transactions" opens `/finance`
  transactions, the month summary and export to the partner; budgets, bills and savings stay
  owner-only.

## Tables

| Table                        | Notes                                                                                     |
| ---------------------------- | ----------------------------------------------------------------------------------------- |
| `shared_workspaces`          | One per owner                                                                             |
| `workspace_members`          | The relationship (spec: `user_relationships`): partner user, status ACTIVE/REVOKED, dates |
| `schedule_occurrence_states` | Status of one occurrence of a recurring series                                            |
| `partner_invitations`        | Email, token hash, expiry (7 days), accepted/revoked                                      |
| `role_permissions`           | Workspace, permission key, allowed                                                        |
| `schedules`, `tasks`         | + `created_by_id`, `updated_by_id`, `assignee_id`, schedules + `status`, `priority`       |
| `assistant_notes`            | Messages, suggestions, reminders, instructions, journal; optional link to a schedule/task |
| `shared_messages`            | Threads by schedule, task, note or general; reactions in `message_reactions`              |
| `notifications`              | + `actor_id`; new collaboration types                                                     |
| `user_preferences`           | Per-user notification preferences (in `user_settings`, not a new table)                   |
| `activity_logs`              | = `audit_logs`, extended with collaboration actions                                       |

## Roadmap and progress

- [x] P1 Account system: workspace, invitations (create, list, revoke, accept with own password),
      partner login, permissions (view, change), revoke access (sessions ended at once), audit,
      owner Settings section, join page
- [x] P2 Shared scheduling: partner access to schedules and tasks with permission checks; creator,
      editor, status, priority, assignee; real-time sync; calendar month view and drag to move
- [x] P3 Assistant Command Center: partner dashboard (today, upcoming, pending, reminders, missed,
      completed), schedule and task managers, lifestyle manager (sleep, workout, cooking routines,
      consistency)
- [x] P4 Planning help: rule-based planner (move, add, mark done/postponed/cancelled, add a
      task, find free time) with overlap warnings, confirmed before anything changes (see the
      decision above: not AI)
- [x] P5 Communication: assistant notes, threaded messages and reactions, collaboration
      notifications with preferences, activity history the owner can filter by person
- [x] P6 Testing and security: permission matrix, account isolation, sync, integrity, responsive
