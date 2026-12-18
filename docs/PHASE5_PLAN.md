# Phase 5 plan: Sleep and Health

Working plan for session 5. Items are checked off as they are built and tested in both editions.

- [x] 1 Sleep — `sleep_logs` (wake-up date, bed/asleep/wake instants computed across midnight,
      awakenings, minutes awake, nap, quality, energy, notes, source USER or IMPORT, stage minutes
      only from imports that provide them), `sleep_factors` (caffeine, exercise, stress, screen
      time, late meal, room, alcohol), `sleep_goals` (preferred bed and wake time, duration goal,
      wind-down and wake-up routines), `sleep_reminders`, `sleep_import_logs`,
      `sleep_device_connections`; analytics in `packages/shared/src/sleep.ts`; Sleep Tracker
      page; `sleep-summary` widget; `SLEEP_REMINDER` notices. Built and tested in both editions
      (CSV is the only import; device and platform integrations are listed as not available).
- [x] 2 Health records — profile notes, conditions, allergies, medications (as the owner
      records them), readings (temperature, blood pressure, heart rate, weight), symptoms,
      appointments, consents; sensitive text encrypted at rest on the server (AES-256-GCM);
      export of selected records; appointment summary; `wellness-reminders` widget.
- [x] 3 Health Checker — deterministic safety rules first (`packages/shared/src/health-safety.ts`):
      emergency signs stop the questionnaire and show the configured emergency guidance; an AI
      provider only with consent (server: optional Anthropic API key; Claude edition: Claude's
      `sample` capability); the AI answer is validated and filtered against the safety rules;
      without AI, a clearly labelled rule-based result; conversation history.
- [x] Widgets, Claude edition, docs, release. All suites green (unit 184, integration 136, e2e 42).

Emergency guidance defaults (configurable; verified 15 Dec 2026): Philippines Unified 911 for
police, fire and medical emergencies; NCMH Crisis Hotline 1553 (landline) or 0917 899 8727 for a
mental-health crisis. The app never claims to place a call.
