# Phase 6 plan: Intelligence

Specification sections 12, 18, 19 and 20, and the Phase 6 list: automation engine, AI Personal
Assistant, AI Cooking Guide, AI photo recognition, weekly reports, smart recommendations.

Ground rules carried from the specification: the app works fully without AI; AI is never
pretended; statistics are always calculated from records, never invented; AI output is labelled
and kept apart from calculated figures; nothing is changed without confirmation; health data goes
to an AI only with the separate health consent.

## Order of work

- [x] 1 **Automation engine** (deterministic, no AI)
  - `automation_rules` (one row per owner and kind: on/off, time, weekdays, settings) and
    `automation_logs` (each run: kind, run key, status, attempts, message, error, times).
  - Time-based: morning briefing, evening review, habit reminder, meal-prep reminder, weekly sleep
    summary, weekly report. Condition and event-based families that already exist become rules
    the owner can switch off: schedule and task reminders, overdue tasks, bill reminders, budget
    alerts, low-stock and expiry alerts, chore, sleep and appointment reminders.
  - Runs every minute inside the existing job runner (lease lock, cursor, retries, catch-up).
    Idempotent by run key (`kind:date`): a run that succeeded never repeats; a failed run is
    retried up to 3 times within 2 hours; after downtime, runs missed in the last 6 hours still
    happen, marked late. "Run now" for testing. Logs kept 60 days.
  - Claude edition: the same engine in the page's reminders loop while the app is open.
- [x] 2 **Reports** (deterministic)
  - Daily, weekly and monthly reports from records: income and expenses, categories and budget
    left, savings and bills, sleep duration and consistency, calories and protein, meal
    consistency (planned vs logged), tasks and events, habits, grocery and household spending.
    Missing data is shown as missing. Sleep and health parts are descriptive.
  - `weekly_reports` keeps a snapshot each week (from the weekly-report automation or on demand).
  - Optional AI summary of the calculated figures, shown separately and labelled.
- [x] 3 **Smart recommendations** (deterministic rules over records, each saying what it is
      based on) as a dashboard widget and in the morning briefing.
- [x] 4 **AI Personal Assistant**
  - Server: Anthropic tool use with permission-checked, read-only tools over the owner's records,
    and proposal tools (create tasks, events, shopping lists) that do nothing until the owner
    confirms each action. No tools for payments, transactions or health-record changes.
  - Claude edition: Claude through `sample` with the same tools running in the page.
  - Without AI: "quick answers" that run the same calculations directly, labelled as such.
- [x] 5 **AI Cooking Guide**: recipe ideas from ingredients on hand, budget and difficulty, with
      substitutions; estimates of nutrition and peso cost labelled as AI estimates; saved to the
      Recipe Library only when the owner chooses. Without AI: recipes from the library that use what
      is in stock, and cook mode. Food-safety guidance from published food-safety sources.
- [x] 6 **Photo recognition**: a food photo estimated by AI (items, portions, uncertainty), edited
      and confirmed by the owner before anything is logged; `food_photo_analyses` keeps the result,
      not the photo.
- [x] 7 Release: phase marker, docs, both editions, all suites, republish.

## Consent

One switch in Settings, "Use AI features", off by default, covers the assistant, report
summaries, cooking ideas and photo estimates; it records when it was decided. Health records and
sleep figures are only ever included when the health AI consent from Phase 5 is also on.
